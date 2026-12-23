import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import {
  createGuestAccessToken,
  GuestAccessConfigError,
  findGuestBookingByEmailAndCode,
  guestAccessCookieName,
  GUEST_ACCESS_MAX_AGE,
  logGuestAccess,
} from '@/domains/booking/services/guestService'
import { guestLookupSchema } from '@/domains/booking/validations/bookingSchema'
import { invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'

export async function GET(req: NextRequest) {
  const ip = getClientIp(req)

  if (!(await checkRateLimit(`guest-bookings:${ip}`, 5, 15 * 60 * 1000))) {
    return NextResponse.json(
      { data: null, error: 'Too many requests' },
      { status: 429 }
    )
  }

  const { searchParams } = req.nextUrl
  const parsed = guestLookupSchema.safeParse({
    email: searchParams.get('email') ?? undefined,
    code: searchParams.get('code') ?? undefined,
  })

  if (!parsed.success) {
    return invalid(parsed.error)
  }

  const { email, code } = parsed.data

  // The email alone (or the code alone) must never reveal bookings
  if (!email || !code) {
    return NextResponse.json(
      { data: null, error: 'email and code are required.' },
      { status: 400 }
    )
  }

  try {
    const booking = await findGuestBookingByEmailAndCode(email, code)

    if (!booking) {
      return NextResponse.json({ data: [], error: null })
    }

    await logGuestAccess({
      email: booking.guestEmail,
      confirmationCode: code,
      bookingId: booking.id,
      ipAddress: ip,
    })

    // Proof of a verified lookup: lets the portal and the PDF/detail routes serve this booking
    const response = NextResponse.json({ data: [booking], error: null })
    response.cookies.set({
      name: guestAccessCookieName(booking.confirmationCode),
      value: createGuestAccessToken(booking.confirmationCode),
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: GUEST_ACCESS_MAX_AGE,
    })
    return response
  } catch (error) {
    logError('guest/bookings:GET', error)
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
