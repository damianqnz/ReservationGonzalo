import Stripe from 'stripe'
import { BookingSource, BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { PaymentInProgressError, PaymentUnverifiedError } from '@/domains/payment/errors'

export function getStripe(config?: ConstructorParameters<typeof Stripe>[1]): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not set')
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY, config)
}

/** A client that fails fast, for calls somebody is waiting on. */
export const sweepStripe = () => getStripe({ timeout: 5000, maxNetworkRetries: 0 })

/** PaymentIntent statuses in which money was taken or is on its way: never replace or free these. */
export const SETTLING_PAYMENT_INTENT_STATUSES: ReadonlySet<Stripe.PaymentIntent.Status> = new Set([
  'processing',
  'requires_capture',
  'succeeded',
])

/**
 * Makes the PaymentIntent unpayable and returns null. When money was taken or is on its
 * way it is left alone and returned. Throws on any Stripe error, including a cancel that
 * lost to a successful payment.
 */
export async function voidPaymentIntent(
  stripe: Stripe,
  paymentIntentId: string,
): Promise<Stripe.PaymentIntent | null> {
  const existing = await stripe.paymentIntents.retrieve(paymentIntentId)
  if (existing.status === 'canceled') return null
  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) return existing
  const cancelled = await stripe.paymentIntents.cancel(paymentIntentId)
  if (cancelled.status !== 'canceled') throw new Error(`PaymentIntent left ${cancelled.status} after cancel`)
  return null
}

/**
 * Before a host cancels a booking: an unpaid online one must no longer be payable. Returns
 * the PaymentIntent the cancellation may rely on (it must still be the stored one), or
 * undefined when Stripe has nothing to do with it. Never call inside a database transaction.
 *
 * @throws {PaymentInProgressError} If the payment succeeded or is on its way.
 * @throws {PaymentUnverifiedError} If Stripe cannot answer.
 */
export async function voidPaymentForCancellation(
  bookingId: string,
): Promise<{ paymentIntentId: string | null } | undefined> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: { status: true, paymentStatus: true, source: true, paymentIntentId: true },
  })
  if (
    !booking ||
    booking.status === BookingStatus.CANCELLED ||
    booking.source !== BookingSource.WEBSITE ||
    booking.paymentStatus === PaymentStatus.PAID ||
    booking.paymentStatus === PaymentStatus.REFUNDED
  ) {
    return undefined
  }
  const { paymentIntentId } = booking
  if (paymentIntentId) {
    let settling: Stripe.PaymentIntent | null
    try {
      settling = await voidPaymentIntent(sweepStripe(), paymentIntentId)
    } catch (error) {
      logError('paymentIntentService host cancel', error, { bookingId, paymentIntentId })
      throw new PaymentUnverifiedError()
    }
    if (settling) throw new PaymentInProgressError()
  }
  return { paymentIntentId }
}
