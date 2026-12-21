import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isAdmin, requireRole } from '@/shared/lib/authz'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import {
  createReservation,
  listReservations,
} from '@/domains/booking/services/reservationService'
import {
  assertBookingsOpen,
  MaintenanceModeError,
} from '@/domains/settings/services/settingsService'
import {
  createReservationSchema,
  listReservationsQuerySchema,
} from '@/domains/booking/validations/bookingSchema'

// ─── Handlers ─────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  try {
    const { searchParams } = new URL(req.url)
    const filters = listReservationsQuerySchema.parse(Object.fromEntries(searchParams))

    const reservations = await listReservations(filters, isAdmin(user) ? null : user.id)

    return NextResponse.json({
      data: reservations,
      error: null,
    })
  } catch (error) {
    console.error('[RESERVATIONS_GET_ERROR]', error)
    return NextResponse.json(
      { data: null, error: 'Failed to fetch reservations.' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(`reservations:${getClientIp(req)}`, 10, 15 * 60 * 1000))) {
    return NextResponse.json(
      { data: null, error: 'Too many requests. Please try again later.' },
      { status: 429 }
    )
  }

  try {
    await assertBookingsOpen()
  } catch (error) {
    if (error instanceof MaintenanceModeError) {
      return NextResponse.json({ data: null, error: error.message }, { status: 503 })
    }
    console.error('[RESERVATIONS_POST_ERROR] maintenance check', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }

  try {
    const body = await req.json()
    const validated = createReservationSchema.parse(body)
    const sessionId = req.cookies.get('rg-session-id')?.value

    const reservation = await createReservation({
      ...validated,
      checkIn: new Date(validated.checkIn),
      checkOut: new Date(validated.checkOut),
      acceptedTerms: validated.acceptedTerms,
      acceptedPrivacy: validated.acceptedPrivacy,
      sessionId,
    })

    return NextResponse.json(
      { data: reservation, error: null },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { data: null, error: error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    console.error('[RESERVATIONS_POST_ERROR]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}
