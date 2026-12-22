import { NextRequest, NextResponse } from 'next/server'
import { BookingStatus } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import {
  validateCoupon,
  applyCoupon,
  revokeCouponUsage,
  CouponConflictError,
} from '@/domains/pricing/services/couponService'
import { updatePaymentIntentAmount } from '@/domains/payment/services/paymentService'
import { BelowMinimumAmountError } from '@/domains/payment/errors'
import { applyCouponSchema } from '@/domains/pricing/validations/couponSchema'

// ─── POST /api/coupons/apply — public ────────────────────────────────────────

/**
 * Applies a validated coupon to a PENDING booking.
 * Order: validate (a sub-minimum final price is rejected here, nothing recorded) → apply →
 * move the Stripe PaymentIntent amount to the final price (total − discount) if one exists.
 * If the PaymentIntent cannot be moved, the redemption is rolled back, so a coupon is never
 * left recorded against a stale PaymentIntent. A duplicate or over-limit redemption answers 409.
 * Error responses carry a stable `code` next to `error`.
 */
export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(`coupons-apply:${getClientIp(req)}`, 5, 10 * 60 * 1000))) {
    return NextResponse.json(
      { data: null, error: 'Too many requests. Please try again later.' },
      { status: 429 },
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = applyCouponSchema.safeParse(body)
  if (!result.success) {
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { code, bookingId } = result.data

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      status: true,
      guestEmail: true,
      paymentIntentId: true,
    },
  })

  if (!booking) {
    return NextResponse.json({ data: null, error: 'Reserva não encontrada.' }, { status: 404 })
  }

  if (booking.status !== BookingStatus.PENDING) {
    return NextResponse.json(
      { data: null, error: 'Apenas reservas pendentes podem usar cupões.' },
      { status: 409 },
    )
  }

  try {
    const validation = await validateCoupon(code, bookingId, booking.guestEmail)
    if (!validation.valid) {
      return NextResponse.json(
        {
          data: null,
          error: validation.error,
          ...('code' in validation && { code: validation.code }),
        },
        { status: 400 },
      )
    }

    await applyCoupon(code, bookingId, booking.guestEmail, validation.discount)

    if (booking.paymentIntentId) {
      try {
        await updatePaymentIntentAmount(booking.paymentIntentId, validation.finalPrice)
      } catch (stripeErr) {
        // Undo the redemption: the booking must not keep a discount its PaymentIntent does not reflect.
        try {
          await revokeCouponUsage(bookingId)
        } catch (rollbackErr) {
          console.error('[coupons/apply/POST] Coupon rollback failed', rollbackErr)
        }
        if (stripeErr instanceof BelowMinimumAmountError) {
          return NextResponse.json(
            { data: null, error: stripeErr.message, code: stripeErr.code },
            { status: 400 },
          )
        }
        // The guest must not pay a stale amount: fail loudly so the client stops before confirming payment.
        console.error('[coupons/apply/POST] Stripe update failed', stripeErr)
        return NextResponse.json(
          { data: null, error: 'Could not update the payment amount. Please reload and try again.' },
          { status: 502 },
        )
      }
    }

    return NextResponse.json({
      data: {
        success: true,
        discount: validation.discount,
        finalPrice: validation.finalPrice,
        description: validation.description,
      },
      error: null,
    })
  } catch (error) {
    if (error instanceof CouponConflictError) {
      return NextResponse.json(
        { data: null, error: error.message, code: error.code },
        { status: error.status },
      )
    }
    console.error('[coupons/apply/POST]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
