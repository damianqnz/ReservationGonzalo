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
import { BelowMinimumAmountError, BookingNotPayableError, PaymentInProgressError } from '@/domains/payment/errors'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import { applyCouponSchema } from '@/domains/pricing/validations/couponSchema'
import { invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'

/** After a rollback: checkout, or a timed-out update, may have left the discounted amount on the PaymentIntent. */
async function restorePaymentIntentAmount(bookingId: string) {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: { status: true, totalPrice: true, discountAmount: true, paymentIntentId: true },
  })
  if (booking?.status === BookingStatus.PENDING && booking.paymentIntentId) {
    await updatePaymentIntentAmount(booking.paymentIntentId, getFinalPrice(booking))
  }
}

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
    return invalid(result.error)
  }

  const { code, bookingId } = result.data

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      status: true,
      guestEmail: true,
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
          code: validation.code,
        },
        { status: 400 },
      )
    }

    await applyCoupon(code, bookingId, booking.guestEmail, validation.discount)

    try {
      // Read after the coupon is written: checkout stores its PaymentIntent and then re-reads the price, so one sees the other
      const current = await db.booking.findUnique({ where: { id: bookingId }, select: { paymentIntentId: true } })
      if (current?.paymentIntentId) {
        await updatePaymentIntentAmount(current.paymentIntentId, validation.finalPrice)
      }
    } catch (stripeErr) {
      // Undo the redemption: the booking must not keep a discount its PaymentIntent does not reflect.
      try {
        await revokeCouponUsage(bookingId)
        await restorePaymentIntentAmount(bookingId)
      } catch (rollbackErr) {
        logError('coupons/apply/POST rollback', rollbackErr, { bookingId })
      }
      if (stripeErr instanceof BelowMinimumAmountError) {
        return NextResponse.json(
          { data: null, error: stripeErr.message, code: stripeErr.code },
          { status: 400 },
        )
      }
      if (stripeErr instanceof PaymentInProgressError) {
        // The PaymentIntent already succeeded or is processing: never create or move another (→ 409).
        return NextResponse.json(
          { data: null, error: stripeErr.message, code: stripeErr.code },
          { status: 409 },
        )
      }
      // The guest must not pay a stale amount: fail loudly so the client stops before confirming payment.
      logError('coupons/apply/POST stripe update', stripeErr, { bookingId })
      return NextResponse.json(
        { data: null, error: 'Could not update the payment amount. Please reload and try again.' },
        { status: 502 },
      )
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
    if (error instanceof BookingNotPayableError) {
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status: 409 })
    }
    logError('coupons/apply/POST', error, { bookingId })
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
