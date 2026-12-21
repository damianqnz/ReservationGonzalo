import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { createManualBooking } from '@/domains/booking/services/reservationService'
import { createNotification } from '@/domains/notification/services/notificationService'
import { NotificationType } from '@/generated/prisma/client'
import { createManualBookingSchema } from '@/domains/booking/validations/bookingSchema'

// ─── POST /api/reservations/manual ───────────────────────────────────────────

export async function POST(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = createManualBookingSchema.safeParse(body)
  if (!result.success) {
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const data = result.data

  try {
    const property = await db.property.findUnique({
      where:  { id: data.propertyId },
      select: { ownerId: true, title: true },
    })

    if (!property) {
      return NextResponse.json({ data: null, error: 'Property not found.' }, { status: 404 })
    }
    if (user.role === 'OWNER' && property.ownerId !== user.id) {
      return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
    }

    const booking = await createManualBooking({
      ...data,
      checkIn:  new Date(data.checkIn),
      checkOut: new Date(data.checkOut),
    })

    // The booking already exists: a failed in-app notification must not fail the request,
    // but it is awaited so the failure is reported instead of lost.
    try {
      await createNotification({
        type:    NotificationType.BOOKING_CONFIRMED,
        title:   'Reserva manual criada',
        message: `Reserva manual para ${data.guestName} em ${property.title} (${booking.confirmationCode})`,
        data:    { bookingId: booking.id },
      })
    } catch (notifyError) {
      logError('reservations/manual/POST notify', notifyError, { bookingId: booking.id })
    }

    return NextResponse.json({ data: booking, error: null }, { status: 201 })
  } catch (error) {
    logError('reservations/manual/POST', error)

    if (error instanceof Error) {
      const msg = error.message
      if (msg.includes('disponibilidade')) {
        return NextResponse.json({ data: null, error: msg }, { status: 409 })
      }
      if (msg.includes('check-out')) {
        return NextResponse.json({ data: null, error: msg }, { status: 400 })
      }
    }

    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
