import { NextRequest, NextResponse } from 'next/server'
import { validateCoupon } from '@/domains/pricing/services/couponService'
import { db } from '@/shared/lib/db'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { validateCouponSchema } from '@/domains/pricing/validations/couponSchema'

// ─── POST /api/coupons/validate — public ─────────────────────────────────────

/**
 * Validates a coupon code for a booking without applying it.
 * Looks up the guest email from the booking (never trusted from client).
 */
export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(`coupons-validate:${getClientIp(req)}`, 5, 10 * 60 * 1000))) {
    return NextResponse.json(
      { data: null, error: 'Demasiados pedidos. Tente novamente mais tarde.' },
      { status: 429 },
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = validateCouponSchema.safeParse(body)
  if (!result.success) {
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { code, bookingId } = result.data

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: { guestEmail: true },
  })
  if (!booking) {
    return NextResponse.json({ data: null, error: 'Reserva não encontrada.' }, { status: 404 })
  }

  try {
    const validation = await validateCoupon(code, bookingId, booking.guestEmail)
    return NextResponse.json({ data: validation, error: null })
  } catch (error) {
    console.error('[coupons/validate/POST]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
