import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { findCheckoutBooking } from '@/domains/booking/services/guestService'
import { getStoredDiscount } from '@/domains/booking/services/reservationService'
import { logError } from '@/shared/lib/logger'

// ─── GET /api/checkout/booking/[id] ───────────────────────────────────────────
// Public on purpose: the guest has no session while paying. The booking id is the
// credential and it only opens a PENDING booking with a live payment hold.

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!(await checkRateLimit(`checkout-booking:${getClientIp(req)}`, 30, 15 * 60 * 1000))) {
    return NextResponse.json({ data: null, error: 'Too many requests' }, { status: 429 })
  }

  const { id } = await params

  try {
    const booking = await findCheckoutBooking(id)

    if (!booking) {
      return NextResponse.json({ data: null, error: 'Booking not found.' }, { status: 404 })
    }

    return NextResponse.json({
      data: { ...booking, discountAmount: await getStoredDiscount(booking.id) },
      error: null,
    })
  } catch (error) {
    logError('checkout/booking/[id]:GET', error)
    return NextResponse.json({ data: null, error: 'Internal server error' }, { status: 500 })
  }
}
