import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import {
  confirmationCodesMatch,
  GuestAccessConfigError,
  findGuestBookingById,
  guestAccessCookieName,
  logGuestAccess,
  verifyGuestAccessToken,
} from '@/domains/booking/services/guestService'
import { guestBookingByIdSchema } from '@/domains/booking/validations/bookingSchema'
import { logError } from '@/shared/lib/logger'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const ip = getClientIp(req)

  if (!(await checkRateLimit(`guest-booking-detail:${ip}`, 10, 15 * 60 * 1000))) {
    return NextResponse.json(
      { data: null, error: 'Too many requests' },
      { status: 429 }
    )
  }

  const { id } = await params

  const parsed = guestBookingByIdSchema.safeParse({
    code: req.nextUrl.searchParams.get('code') ?? undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      { data: null, error: 'code param is required' },
      { status: 400 }
    )
  }

  const { code } = parsed.data

  try {
    // Same answer whether or not the id exists: no proof for this code, no data
    if (!verifyGuestAccessToken(code, req.cookies.get(guestAccessCookieName(code))?.value)) {
      return NextResponse.json({ data: null, error: 'Forbidden' }, { status: 403 })
    }

    const booking = await findGuestBookingById(id)

    // Unknown id and wrong code are indistinguishable
    if (!booking || !confirmationCodesMatch(booking.confirmationCode, code)) {
      return NextResponse.json(
        { data: null, error: 'Not found' },
        { status: 404 }
      )
    }

    await logGuestAccess({
      email: booking.guestEmail,
      confirmationCode: booking.confirmationCode,
      bookingId: booking.id,
      ipAddress: ip,
    })

    return NextResponse.json({ data: booking, error: null })
  } catch (error) {
    logError('guest/bookings/[id]:GET', error)
    if (error instanceof GuestAccessConfigError) {
      return NextResponse.json(
        { data: null, error: 'Service temporarily unavailable.' },
        { status: 503 }
      )
    }
    return NextResponse.json(
      { data: null, error: 'Internal server error' },
      { status: 500 }
    )
  }
}
