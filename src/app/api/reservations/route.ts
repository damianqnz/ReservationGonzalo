import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isAdmin, requireRole } from '@/shared/lib/authz'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import {
  createReservation,
  listReservations,
} from '@/domains/booking/services/reservationService'
import { bookerCookie } from '@/domains/booking/services/guestLink'
import {
  assertBookingsOpen,
  MaintenanceModeError,
} from '@/domains/settings/services/settingsService'
import {
  createReservationSchema,
  listReservationsQuerySchema,
} from '@/domains/booking/validations/bookingSchema'
import { invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { LOCALE_COOKIE, normalizeLocale } from '@/i18n/config'

function ruleErrorResponse(error: unknown): NextResponse | null {
  if (!error || typeof error !== 'object') return null
  const candidate = error as { status?: unknown; message?: unknown }
  if (
    typeof candidate.status === 'number' &&
    candidate.status >= 400 &&
    candidate.status < 500 &&
    typeof candidate.message === 'string'
  ) {
    return NextResponse.json({ data: null, error: candidate.message }, { status: candidate.status })
  }
  if (!(error instanceof Error)) return null
  const message = error.message
  if (/not available for these dates|not available for booking/i.test(message)) {
    return NextResponse.json({ data: null, error: message }, { status: 409 })
  }
  if (/maximum of|Minimum stay|Maximum stay|room must be selected|Check-out must be after/i.test(message)) {
    return NextResponse.json({ data: null, error: message }, { status: 400 })
  }
  if (/Property not found|Room not found/i.test(message)) {
    return NextResponse.json({ data: null, error: message }, { status: 404 })
  }
  return null
}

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
    logError('reservations:GET', error)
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
    logError('reservations:maintenance', error)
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
      guestLocale: normalizeLocale(req.cookies.get(LOCALE_COOKIE)?.value) ?? undefined,
    })

    const response = NextResponse.json(
      { data: reservation, error: null },
      { status: 201 }
    )
    try {
      response.cookies.set(bookerCookie(reservation.id))
    } catch (error) {
      // The booking stands; its browser is offered the email + code form after paying
      logError('reservations:bookerCookie', error)
    }
    return response
  } catch (error) {
    if (error instanceof z.ZodError) {
      return invalid(error)
    }

    const clean = ruleErrorResponse(error)
    if (clean) return clean

    logError('reservations:POST', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 }
    )
  }
}
