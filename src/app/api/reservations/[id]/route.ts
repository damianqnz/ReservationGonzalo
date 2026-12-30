import { NextRequest, NextResponse } from 'next/server'
import { BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { sendAccessIfDue } from '@/domains/notification/services/guestMessageService'
import { assertBookingAccess, isAdmin, requireRole } from '@/shared/lib/authz'
import {
  getReservation,
  ReservationRuleError,
  updateReservation,
} from '@/domains/booking/services/reservationService'
import { updateReservationSchema } from '@/domains/booking/validations/bookingSchema'
import { invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { voidPaymentForCancellation } from '@/domains/payment/services/paymentIntentService'
import { PaymentInProgressError, PaymentMismatchError, PaymentUnverifiedError } from '@/domains/payment/errors'

// ─── GET /api/reservations/[id] ───────────────────────────────────────────────

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response
    const { user } = guard

    const { id } = await params

    // Scoped lookup: a booking of someone else's property is indistinguishable from a missing one
    const booking = await getReservation(id, isAdmin(user) ? undefined : user.id)

    if (!booking) {
      return NextResponse.json({ data: null, error: 'Reservation not found.' }, { status: 404 })
    }

    return NextResponse.json({ data: booking, error: null }, { status: 200 })
  } catch (error) {
    logError('reservations/[id]:GET', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}

// ─── PATCH /api/reservations/[id] ─────────────────────────────────────────────

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // The session and ownership checks run inside the try: a DB error is a { data, error } 500
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const { id } = await params

    const access = await assertBookingAccess(guard.user, id)
    if (!access.ok) return access.response

    let body: unknown
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
    }

    const result = updateReservationSchema.safeParse(body)
    if (!result.success) {
      return invalid(result.error)
    }

    const { action, ...rest } = result.data

    const updateData: Record<string, unknown> = { ...rest }
    if (action === 'checkin') {
      updateData.checkedInAt = new Date()
    } else if (action === 'checkout') {
      updateData.checkedOutAt = new Date()
      updateData.status       = BookingStatus.COMPLETED
    }

    const voided =
      updateData.status === BookingStatus.CANCELLED ? await voidPaymentForCancellation(id) : undefined
    const booking = await updateReservation(id, updateData, voided)
    if (updateData.status === BookingStatus.CONFIRMED || updateData.paymentStatus === PaymentStatus.PAID) {
      await sendAccessIfDue({ bookingIds: [id] })
    }
    return NextResponse.json({ data: booking, error: null }, { status: 200 })
  } catch (error) {
    logError('reservations/[id]:PATCH', error)

    if (error instanceof ReservationRuleError) {
      return NextResponse.json({ data: null, error: error.message }, { status: error.status })
    }
    if (
      error instanceof PaymentInProgressError ||
      error instanceof PaymentMismatchError ||
      error instanceof PaymentUnverifiedError
    ) {
      const status = error instanceof PaymentUnverifiedError ? 502 : 409
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status })
    }

    if (error && typeof error === 'object') {
      const candidate = error as { status?: unknown; message?: unknown }
      if (
        typeof candidate.status === 'number' &&
        candidate.status >= 400 &&
        candidate.status < 500 &&
        typeof candidate.message === 'string'
      ) {
        return NextResponse.json({ data: null, error: candidate.message }, { status: candidate.status })
      }
    }

    if (error instanceof Error) {
      const msg = error.message
      if (msg.includes('not found')) {
        return NextResponse.json({ data: null, error: msg }, { status: 404 })
      }
      if (msg.includes('Cannot cancel')) {
        return NextResponse.json({ data: null, error: msg }, { status: 409 })
      }
    }

    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
