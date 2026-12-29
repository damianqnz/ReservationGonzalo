import Stripe from 'stripe'
import { BookingSource, BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { PaymentInProgressError, PaymentMismatchError, PaymentUnverifiedError } from '@/domains/payment/errors'
import { getFinalPrice, toStripeAmount } from '@/domains/pricing/services/finalPrice'

export function getStripe(config?: ConstructorParameters<typeof Stripe>[1]): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not set')
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY, config)
}

/** A client that fails fast, for calls somebody is waiting on. */
export const sweepStripe = () => getStripe({ timeout: 5000, maxNetworkRetries: 0 })

export function isStripeResourceMissing(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing'
  )
}

/** A restricted key may read PaymentIntents and yet not their charges. */
export function isStripePermissionError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'type' in error && error.type === 'StripePermissionError'
}

/** PaymentIntent statuses in which money was taken or is on its way: never replace or free these. */
export const SETTLING_PAYMENT_INTENT_STATUSES: ReadonlySet<Stripe.PaymentIntent.Status> = new Set([
  'processing',
  'requires_capture',
  'succeeded',
])

/** Whether the money is exactly the booking's final price in EUR: only that may confirm it. */
export function matchesBookingPrice(
  money: { amount: number; currency: string },
  booking: { totalPrice: number; discountAmount: number | null },
): boolean {
  return money.currency === 'eur' && money.amount === toStripeAmount(getFinalPrice(booking))
}

/** The PaymentIntent with its charge, and whether that charge was refunded in full. */
export async function retrieveWithRefund(stripe: Stripe, paymentIntentId: string) {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] })
  const charge = intent.latest_charge
  return { intent, refunded: typeof charge === 'object' && charge?.refunded === true }
}

/**
 * Makes the PaymentIntent unpayable and returns null, or 'refunded' when all its money was
 * given back. When money was taken or is on its
 * way it is left alone and returned. Throws on any Stripe error, including a cancel that
 * lost to a successful payment.
 */
export async function voidPaymentIntent(
  stripe: Stripe,
  paymentIntentId: string,
): Promise<Stripe.PaymentIntent | 'refunded' | null> {
  const { intent: existing, refunded } = await retrieveWithRefund(stripe, paymentIntentId)
  if (existing.status === 'succeeded' && refunded) return 'refunded'
  if (existing.status === 'canceled') return null
  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) return existing
  const cancelled = await stripe.paymentIntents.cancel(paymentIntentId)
  if (cancelled.status !== 'canceled') throw new Error(`PaymentIntent left ${cancelled.status} after cancel`)
  return null
}

/**
 * Before a host cancels a booking: an unpaid online one must no longer be payable. Returns
 * the PaymentIntent the cancellation may rely on (it must still be the stored one), or
 * undefined when Stripe has nothing to do with it. A PaymentIntent unknown to Stripe does not
 * block the host. Never call inside a database transaction.
 *
 * @throws {PaymentInProgressError} If the payment succeeded or is on its way.
 * @throws {PaymentMismatchError} If it succeeded but cannot confirm the booking.
 * @throws {PaymentUnverifiedError} If Stripe cannot answer.
 */
export async function voidPaymentForCancellation(
  bookingId: string,
): Promise<{ paymentIntentId: string | null; refunded?: true } | undefined> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: { status: true, paymentStatus: true, source: true, paymentIntentId: true, totalPrice: true, discountAmount: true },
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
    let settling: Awaited<ReturnType<typeof voidPaymentIntent>> = null
    try {
      settling = await voidPaymentIntent(sweepStripe(), paymentIntentId)
    } catch (error) {
      logError('paymentIntentService host cancel', error, { bookingId, paymentIntentId })
      if (!isStripeResourceMissing(error)) throw new PaymentUnverifiedError()
    }
    if (settling === 'refunded') return { paymentIntentId, refunded: true }
    if (settling?.status === 'succeeded' && !matchesBookingPrice(settling, booking)) throw new PaymentMismatchError()
    if (settling) throw new PaymentInProgressError()
  }
  return { paymentIntentId }
}
