import { NextRequest, NextResponse } from 'next/server'
import { guestAccessCookie, logGuestAccess, openGuestLink } from '@/domains/booking/services/guestService'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { logError } from '@/shared/lib/logger'

/** One answer for every failure: the email + code form, which says nothing about the booking. */
const FALLBACK_PATH = '/login?tab=guest&link=invalid'

/** Relative `Location`, built here only: nothing from the request can choose the destination. */
function redirectTo(path: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: path,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}

/** Opens the signed link of a guest email: sets the access cookie and drops the token from the URL. */
export async function GET(req: NextRequest) {
  const ip = getClientIp(req)
  try {
    if (!(await checkRateLimit(`guest-access-link:${ip}`, 30, 15 * 60 * 1000))) {
      return redirectTo(FALLBACK_PATH)
    }
    const booking = await openGuestLink(req.nextUrl.searchParams.get('token') ?? undefined)
    if (!booking) return redirectTo(FALLBACK_PATH)

    await logGuestAccess({
      email: booking.guestEmail,
      confirmationCode: booking.confirmationCode,
      bookingId: booking.id,
      ipAddress: ip,
    })

    const response = redirectTo(`/portal/${encodeURIComponent(booking.confirmationCode)}`)
    response.cookies.set(guestAccessCookie(booking.confirmationCode))
    return response
  } catch (error) {
    logError('guest/access:GET', error)
    return redirectTo(FALLBACK_PATH)
  }
}
