import Stripe from 'stripe'
import { BookingStatus, NotificationType, PaymentStatus } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { cancelPendingReservation } from '@/domains/booking/services/reservationService'
import { createNotification } from '@/domains/notification/services/notificationService'
import { getFinalPrice, toStripeAmount } from '@/domains/pricing/services/finalPrice'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { logError } from '@/shared/lib/logger'
import {
  EMAIL_BOOKING_SELECT,
  sendBookingConfirmationToGuest,
  sendNewBookingNotificationToOwner,
} from '@/domains/notification/services/emailService'

// ─── Stripe singleton ─────────────────────────────────────────────────────────

function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not set')
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY)
}

// ─── Shared booking select ────────────────────────────────────────────────────

const PAYMENT_BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  totalPrice: true,
  discountAmount: true,
  status: true,
  paymentIntentId: true,
  property: {
    select: {
      title: true,
    },
  },
} as const

// ─── Checkout (S4) ────────────────────────────────────────────────────────────

/** PaymentIntent statuses in which Stripe still allows changing the amount. */
const UPDATABLE_PAYMENT_INTENT_STATUSES: ReadonlySet<Stripe.PaymentIntent.Status> = new Set([
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
])

function isStripeResourceMissing(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing'
  )
}

/**
 * Returns the booking's existing PaymentIntent with its amount corrected, or null
 * when it cannot be reused (gone, or already processing/succeeded/canceled).
 */
async function reusePaymentIntent(
  stripe: Stripe,
  paymentIntentId: string,
  amount: number,
): Promise<{ clientSecret: string; paymentIntentId: string } | null> {
  let existing: Stripe.PaymentIntent
  try {
    existing = await stripe.paymentIntents.retrieve(paymentIntentId)
  } catch (error) {
    if (isStripeResourceMissing(error)) return null
    throw error
  }

  if (!UPDATABLE_PAYMENT_INTENT_STATUSES.has(existing.status)) return null

  const current =
    existing.amount === amount
      ? existing
      : await stripe.paymentIntents.update(paymentIntentId, { amount })

  if (!current.client_secret) {
    throw new Error('Stripe did not return a client_secret')
  }
  return { clientSecret: current.client_secret, paymentIntentId: current.id }
}

/**
 * Sets the amount of an existing, not-yet-confirmed PaymentIntent to the booking's
 * final price (total − discount). Used when a coupon is applied after checkout started.
 */
export async function updatePaymentIntentAmount(paymentIntentId: string, finalPrice: number) {
  await getStripe().paymentIntents.update(paymentIntentId, { amount: toStripeAmount(finalPrice) })
}

/**
 * Returns a Stripe PaymentIntent for the given booking, charging the final price
 * (totalPrice − discountAmount, in cents, EUR). An existing PaymentIntent is reused
 * only while Stripe still allows updating it (its amount is corrected); otherwise a
 * new one is created. The PaymentIntent id is stored on the booking.
 * Metadata includes bookingId and confirmationCode for webhook correlation.
 *
 * @param bookingId - Internal booking ID (cuid)
 * @param successUrl - URL Stripe redirects to after successful payment
 * @param cancelUrl - URL Stripe redirects to after cancelled payment
 * @returns clientSecret and paymentIntentId
 * @throws {Error} If booking not found or not in PENDING status
 */
export async function createCheckoutSession(
  bookingId: string,
  successUrl: string,
  cancelUrl: string,
): Promise<{ clientSecret: string; paymentIntentId: string }> {
  void successUrl
  void cancelUrl

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: PAYMENT_BOOKING_SELECT,
  })

  if (!booking) {
    throw new Error('Booking not found')
  }

  if (booking.status !== BookingStatus.PENDING) {
    throw new Error(`Cannot create payment for a booking with status ${booking.status}`)
  }

  const stripe = getStripe()
  const amount = toStripeAmount(getFinalPrice(booking))

  if (booking.paymentIntentId) {
    const reused = await reusePaymentIntent(stripe, booking.paymentIntentId, amount)
    if (reused) return reused
  }

  const paymentIntent = await stripe.paymentIntents.create({
    amount,
    currency: 'eur',
    metadata: {
      bookingId: booking.id,
      confirmationCode: booking.confirmationCode,
    },
  })

  if (!paymentIntent.client_secret) {
    throw new Error('Stripe did not return a client_secret')
  }

  await db.booking.update({
    where: { id: booking.id },
    data: { paymentIntentId: paymentIntent.id },
  })

  return {
    clientSecret: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id,
  }
}

// ─── Webhook processing (S6) ─────────────────────────────────────────────────

/**
 * Records the Stripe event id (insert first). Returns false when the event was
 * already processed — the caller must then do nothing. Runs on the caller's
 * transaction, so a failure in the handler rolls the claim back and Stripe's
 * retry is processed normally.
 */
async function claimStripeEvent(tx: Prisma.TransactionClient, event: Stripe.Event): Promise<boolean> {
  const { count } = await tx.processedStripeEvent.createMany({
    data: [{ id: event.id, type: event.type }],
    skipDuplicates: true,
  })
  return count === 1
}

/**
 * Processes an already-verified Stripe event, at most once per event id.
 * Call this after constructEvent succeeds — signature verification is the caller's responsibility.
 *
 * Handles:
 *   - payment_intent.succeeded → confirms a PENDING booking
 *   - payment_intent.payment_failed → cancels the booking only if it is still PENDING
 *
 * @throws {Error} On processing failure; the event is not recorded, so Stripe may retry it.
 */
export async function processStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'payment_intent.succeeded': {
      const paymentIntent = event.data.object as Stripe.PaymentIntent
      const outcome = await db.$transaction(async (tx) => {
        if (!(await claimStripeEvent(tx, event))) return null
        return confirmInTransaction(tx, paymentIntent.id)
      })
      if (outcome?.newlyConfirmed) await dispatchConfirmationEffects(outcome)
      break
    }

    case 'payment_intent.payment_failed': {
      const paymentIntent = event.data.object as Stripe.PaymentIntent
      const bookingId = paymentIntent.metadata?.bookingId
      if (!bookingId) break
      await db.$transaction(async (tx) => {
        if (!(await claimStripeEvent(tx, event))) return
        await cancelPendingReservation(tx, bookingId)
      })
      break
    }

    default:
      // Ignore unhandled event types
      break
  }
}

type ConfirmOutcome = { bookingId: string; ownerId: string; newlyConfirmed: boolean }

/**
 * Check-and-update in one statement on the caller's transaction: the booking moves
 * PENDING → CONFIRMED/PAID only if it is still PENDING, and the owner notification
 * is created with the same transaction client so it rolls back with the confirmation.
 */
async function confirmInTransaction(
  tx: Prisma.TransactionClient,
  paymentIntentId: string,
): Promise<ConfirmOutcome> {
  const { count } = await tx.booking.updateMany({
    where: { paymentIntentId, status: BookingStatus.PENDING },
    data: { status: BookingStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID },
  })

  const booking = await tx.booking.findFirst({
    where: { paymentIntentId },
    select: { id: true, status: true, confirmationCode: true, property: { select: { ownerId: true } } },
  })

  if (!booking) {
    throw new Error(`Booking not found for paymentIntentId: ${paymentIntentId}`)
  }

  if (count === 0) {
    // Already confirmed → idempotent. Any other status means money arrived for a
    // booking that is no longer PENDING (e.g. expired): surface it for manual follow-up.
    if (booking.status !== BookingStatus.CONFIRMED) {
      logError(
        'paymentService confirm',
        new Error('payment succeeded for a non-PENDING booking'),
        { bookingId: booking.id, status: booking.status, paymentIntentId },
      )
    }
    return { bookingId: booking.id, ownerId: booking.property.ownerId, newlyConfirmed: false }
  }

  await createNotification(
    {
      type: NotificationType.BOOKING_CONFIRMED,
      title: 'Reserva Confirmada',
      message: `Reserva ${booking.confirmationCode} foi confirmada após pagamento.`,
      data: { bookingId: booking.id, confirmationCode: booking.confirmationCode },
    },
    tx,
  )

  return { bookingId: booking.id, ownerId: booking.property.ownerId, newlyConfirmed: true }
}

/**
 * Emails + push after a confirmation commits. Awaited (so a serverless runtime does not
 * freeze them mid-flight) but a failure is only logged — it must NOT affect the confirmation.
 */
async function dispatchConfirmationEffects({ bookingId, ownerId }: ConfirmOutcome): Promise<void> {
  const fullBooking = await db.booking.findUnique({
    where: { id: bookingId },
    select: EMAIL_BOOKING_SELECT,
  })
  if (!fullBooking) return

  const results = await Promise.allSettled([
    sendBookingConfirmationToGuest(fullBooking),
    sendNewBookingNotificationToOwner(fullBooking),
    sendPushToOwner(
      {
        title: '🎉 Nova reserva confirmada!',
        body:  `${fullBooking.guestName} reservou ${fullBooking.nights} noite${fullBooking.nights !== 1 ? 's' : ''}.`,
        url:   '/dashboard/reservations',
      },
      { type: NotificationType.BOOKING_CONFIRMED, ownerId },
    ),
  ])
  for (const result of results) {
    if (result.status === 'rejected') {
      logError('paymentService confirmation effects', result.reason, { bookingId })
    }
  }
}

/**
 * Confirms a reservation after successful Stripe payment.
 * Idempotent — calling this twice for the same paymentIntentId is safe.
 *
 * In one transaction: conditionally moves the booking PENDING → CONFIRMED/PAID and
 * creates the BOOKING_CONFIRMED notification (using the transaction client, so a
 * notification failure rolls the confirmation back).
 *
 * @param paymentIntentId - Stripe PaymentIntent ID (pi_...)
 * @returns The booking
 * @throws {Error} If no booking is found with the given paymentIntentId
 */
export async function confirmReservation(paymentIntentId: string) {
  const outcome = await db.$transaction((tx) => confirmInTransaction(tx, paymentIntentId))
  if (outcome.newlyConfirmed) await dispatchConfirmationEffects(outcome)

  return db.booking.findUnique({
    where: { id: outcome.bookingId },
    select: PAYMENT_BOOKING_SELECT,
  })
}
