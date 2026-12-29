import Stripe from 'stripe'
import { BookingSource, BookingStatus, NotificationType, PaymentStatus } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { cancelPendingReservation } from '@/domains/booking/services/reservationService'
import { createNotification, notifyAllOwnerAdmins } from '@/domains/notification/services/notificationService'
import { getFinalPrice, isBelowStripeMinimum, toStripeAmount } from '@/domains/pricing/services/finalPrice'
import { releaseCouponUsage } from '@/domains/pricing/services/couponService'
import {
  BelowMinimumAmountError,
  BookingNotPayableError,
  PaymentInProgressError,
} from '@/domains/payment/errors'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { logError } from '@/shared/lib/logger'
import {
  EMAIL_BOOKING_SELECT,
  sendBookingConfirmationToGuest,
  sendNewBookingNotificationToOwner,
  sendUnexpectedPaymentToOwner,
} from '@/domains/notification/services/emailService'

// ─── Stripe singleton ─────────────────────────────────────────────────────────

function getStripe(config?: ConstructorParameters<typeof Stripe>[1]): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not set')
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY, config)
}

// ─── Shared booking select ────────────────────────────────────────────────────

const PAYMENT_BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  totalPrice: true,
  discountAmount: true,
  status: true,
  paymentStatus: true,
  expiresAt: true,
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

/** PaymentIntent statuses in which money was taken or is on its way: never replace or free these. */
const SETTLING_PAYMENT_INTENT_STATUSES: ReadonlySet<Stripe.PaymentIntent.Status> = new Set([
  'processing',
  'requires_capture',
  'succeeded',
])

function isStripeResourceMissing(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing'
  )
}

/**
 * Returns the booking's existing PaymentIntent with its amount corrected, or null
 * when it cannot be reused (gone or canceled).
 *
 * @throws {PaymentInProgressError} If it already succeeded or is processing: replacing it would charge twice.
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

  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) throw new PaymentInProgressError()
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
 * A final price of 0 cancels the PaymentIntent (Stripe rejects a zero amount and the
 * booking is confirmed without payment by the next checkout call).
 *
 * @throws {BelowMinimumAmountError} If 0 < finalPrice < €0.50 (Stripe cannot charge it).
 */
export async function updatePaymentIntentAmount(paymentIntentId: string, finalPrice: number) {
  if (isBelowStripeMinimum(finalPrice)) throw new BelowMinimumAmountError()
  const stripe = getStripe()
  // Check the PaymentIntent's status first (L13 R3-004, L14 R4-003): money that was
  // taken or is on its way is never freed (zero-price cancel) nor moved.
  const existing = await stripe.paymentIntents.retrieve(paymentIntentId)
  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) throw new PaymentInProgressError()
  if (finalPrice === 0) {
    // Only a still-updatable PaymentIntent can be cancelled; a canceled/missing state
    // would make Stripe reject the call. Let a resource_missing retrieval error propagate
    // (same class of failure the cancel/update used to raise).
    if (UPDATABLE_PAYMENT_INTENT_STATUSES.has(existing.status)) {
      await stripe.paymentIntents.cancel(paymentIntentId)
    }
    return
  }
  await stripe.paymentIntents.update(paymentIntentId, { amount: toStripeAmount(finalPrice) })
}

/**
 * Cancels the booking's leftover PaymentIntent before it is confirmed for free, so the
 * guest can never also be charged. A missing or already canceled one is fine.
 *
 * @throws {PaymentInProgressError} If it already succeeded or is processing.
 */
async function releasePaymentIntent(stripe: Stripe, paymentIntentId: string): Promise<void> {
  let existing: Stripe.PaymentIntent
  try {
    existing = await stripe.paymentIntents.retrieve(paymentIntentId)
  } catch (error) {
    if (isStripeResourceMissing(error)) return
    throw error
  }
  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) throw new PaymentInProgressError()
  if (UPDATABLE_PAYMENT_INTENT_STATUSES.has(existing.status)) {
    await stripe.paymentIntents.cancel(paymentIntentId)
  }
}

/**
 * A free booking (final price 0) was submitted without the guest accepting the terms: it must
 * never be confirmed that way. Thrown after the leftover PaymentIntent is released; the booking stays PENDING. → 400 `TERMS_REQUIRED`
 */
export class TermsRequiredError extends Error {
  readonly code = 'TERMS_REQUIRED'
  constructor() {
    super('You must accept the terms and conditions to confirm this booking.')
    this.name = 'TermsRequiredError'
  }
}

/** What a checkout call yields: a PaymentIntent to pay, or a booking confirmed because nothing is owed. */
export type CheckoutSession =
  | { clientSecret: string; paymentIntentId: string }
  | { confirmedWithoutPayment: true; bookingId: string; confirmationCode: string }

/**
 * Returns a Stripe PaymentIntent for the given booking, charging the final price
 * (totalPrice − discountAmount, in cents, EUR). An existing PaymentIntent is reused
 * only while Stripe still allows updating it (its amount is corrected); otherwise a
 * new one is created. The PaymentIntent id is stored on the booking.
 * Metadata includes bookingId and confirmationCode for webhook correlation.
 *
 * A final price of exactly 0 (100% coupon) never reaches Stripe: the booking is confirmed
 * as PAID in the same transaction the webhook uses, and `confirmedWithoutPayment` is returned.
 *
 * @param bookingId - Internal booking ID (cuid)
 * @param successUrl - URL Stripe redirects to after successful payment
 * @param cancelUrl - URL Stripe redirects to after cancelled payment
 * @param termsAccepted - The guest accepted the terms; a free booking is never confirmed without it
 * @returns clientSecret and paymentIntentId, or `confirmedWithoutPayment` for a free booking
 * @throws {Error} If booking not found
 * @throws {BookingNotPayableError} If it is not PENDING, already paid or its payment hold expired
 * @throws {PaymentInProgressError} If a PaymentIntent of the booking already succeeded or is processing
 * @throws {BelowMinimumAmountError} If 0 < final price < €0.50
 * @throws {TermsRequiredError} If the final price is 0 and `termsAccepted` is not true (a leftover PaymentIntent is canceled first; the booking stays PENDING)
 */
export async function createCheckoutSession(
  bookingId: string,
  successUrl: string,
  cancelUrl: string,
  termsAccepted = false,
): Promise<CheckoutSession> {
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
    throw new BookingNotPayableError(`a booking with status ${booking.status}`)
  }
  if (booking.paymentStatus === PaymentStatus.PAID) {
    throw new BookingNotPayableError('a booking that is already paid')
  }
  if (booking.expiresAt && booking.expiresAt.getTime() <= Date.now()) {
    throw new BookingNotPayableError('an expired booking')
  }

  const finalPrice = getFinalPrice(booking)

  if (finalPrice === 0) {
    // Release first: a refused free booking must not leave a stale PaymentIntent that could still charge the guest
    if (booking.paymentIntentId) await releasePaymentIntent(getStripe(), booking.paymentIntentId)
    if (!termsAccepted) throw new TermsRequiredError()
    const outcome = await db.$transaction((tx) => confirmFreeInTransaction(tx, booking.id))
    // Best-effort (L14 R3-003/R4-002): the booking is already confirmed and committed;
    // a failure in the effects is only logged, never surfaced as an error here.
    if (outcome.newlyConfirmed) await dispatchConfirmationEffects(outcome)
    return { confirmedWithoutPayment: true, bookingId: booking.id, confirmationCode: booking.confirmationCode }
  }

  if (isBelowStripeMinimum(finalPrice)) throw new BelowMinimumAmountError()

  const stripe = getStripe()
  const amount = toStripeAmount(finalPrice)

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

  const stored = await db.booking.updateMany({
    where: { id: booking.id, status: BookingStatus.PENDING, paymentIntentId: booking.paymentIntentId },
    data: { paymentIntentId: paymentIntent.id },
  })
  if (stored.count === 0) {
    // Cancelled, or another call stored its PaymentIntent first: this one must never be payable
    await stripe.paymentIntents.cancel(paymentIntent.id)
    return createCheckoutSession(bookingId, successUrl, cancelUrl, termsAccepted)
  }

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
 *   - payment_intent.succeeded → confirms a PENDING booking; money for any other one is flagged
 *
 * A declined card (payment_intent.payment_failed) changes nothing: the guest may retry until
 * the hold expires, and releaseAbandonedHolds frees it afterwards.
 *
 * @throws {Error} On processing failure; the event is not recorded, so Stripe may retry it.
 */
export async function processStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case 'payment_intent.succeeded': {
      const paymentIntent = event.data.object as Stripe.PaymentIntent
      const result = await db.$transaction(async (tx) => {
        if (!(await claimStripeEvent(tx, event))) return null
        return confirmInTransaction(tx, paymentIntent.id, paymentIntent.metadata?.bookingId, paymentIntent.amount)
      })
      if (!result) break
      if (result.kind === 'unmatched') {
        // Permanent failure: no booking will ever match this PaymentIntent, so a retry
        // (a 500) is a multi-day Stripe retry storm. Acknowledge instead, with a log and
        // a persisted reconciliation signal for the owners.
        await recordUnmatchedPayment(paymentIntent)
        break
      }
      if (result.outcome.newlyConfirmed) await dispatchConfirmationEffects(result.outcome)
      if (result.outcome.unexpectedPayment) await emailUnexpectedPayment(result.outcome.bookingId, paymentIntent.amount)
      break
    }

    default:
      // Ignore unhandled event types
      break
  }
}

/**
 * Terminal handling of a succeeded payment that matches no booking: neither the
 * PaymentIntent id nor the metadata bookingId resolves to one. Retrying can never fix
 * this (L13 R4-003, L14 R4-004), so the failure is logged and every OWNER/ADMIN gets a
 * persisted in-app reconciliation signal (notificationService); if that too fails, the
 * log lines are the reconciliation record. Transient failures (e.g. DB) keep throwing,
 * so Stripe retries them.
 */
async function recordUnmatchedPayment(paymentIntent: Stripe.PaymentIntent): Promise<void> {
  logError(
    'paymentService webhook',
    new Error('payment succeeded for a PaymentIntent that matches no booking'),
    {
      paymentIntentId: paymentIntent.id,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
    },
  )
  const amount =
    typeof paymentIntent.amount === 'number'
      ? `€${(paymentIntent.amount / 100).toFixed(2)}`
      : 'um valor'
  try {
    await notifyAllOwnerAdmins({
      type: NotificationType.PAYMENT_RECEIVED,
      title: 'Pagamento sem reserva associada',
      message: `Foi recebido um pagamento de ${amount} (${paymentIntent.id}) que não corresponde a nenhuma reserva. Verifique no Stripe.`,
      data: {
        paymentIntentId: paymentIntent.id,
        amount: paymentIntent.amount ?? null,
        currency: paymentIntent.currency ?? null,
      },
    })
  } catch (error) {
    logError('paymentService webhook reconciliation', error, { paymentIntentId: paymentIntent.id })
  }
}

type ConfirmOutcome = {
  bookingId: string
  ownerId: string
  newlyConfirmed: boolean
  unexpectedPayment?: boolean
}

const CONFIRM_BOOKING_SELECT = {
  id: true,
  status: true,
  paymentStatus: true,
  paymentIntentId: true,
  confirmationCode: true,
  property: { select: { ownerId: true } },
} as const

type ConfirmBooking = {
  id: string
  status: BookingStatus
  paymentStatus: PaymentStatus
  paymentIntentId: string | null
  confirmationCode: string
  property: { ownerId: string }
}

/**
 * Money arrived that no booking was waiting for. The owner and admins are told in the same
 * transaction that claims the event, so a failure here makes Stripe retry. No automatic refund.
 */
async function flagUnexpectedPayment(
  tx: Prisma.TransactionClient,
  booking: ConfirmBooking,
  paymentIntentId: string,
  amount?: number,
): Promise<void> {
  logError('paymentService confirm', new Error('payment succeeded for a booking that was not awaiting it'), {
    bookingId: booking.id,
    status: booking.status,
    paymentIntentId,
    storedPaymentIntentId: booking.paymentIntentId,
  })
  const value = typeof amount === 'number' ? `€${(amount / 100).toFixed(2)}` : 'um valor'
  await notifyAllOwnerAdmins(
    {
      type: NotificationType.PAYMENT_RECEIVED,
      title: 'Pagamento inesperado: verificar',
      message: `Foi recebido um pagamento de ${value} (${paymentIntentId}) para a reserva ${booking.confirmationCode}, que não o aguardava. Reembolse o hóspede no Stripe ou volte a marcar a estadia com ele.`,
      data: { bookingId: booking.id, paymentIntentId, amount: amount ?? null },
    },
    { ownerId: booking.property.ownerId, client: tx },
  )
}

/**
 * Last step of every confirmation, on the caller's transaction. `count` is how many rows
 * the conditional PENDING → CONFIRMED update touched: 0 means it was not (or no longer)
 * PENDING, so nothing is notified. The owner notification uses the same transaction
 * client, so it rolls back with the confirmation.
 */
async function finishConfirmation(
  tx: Prisma.TransactionClient,
  count: number,
  booking: ConfirmBooking,
  paymentIntentId: string | null,
  amount?: number,
): Promise<ConfirmOutcome> {
  const outcome = { bookingId: booking.id, ownerId: booking.property.ownerId }

  if (count === 0) {
    // A repeat of a payment already recorded on this booking is silent
    const recorded =
      (booking.paymentStatus === PaymentStatus.PAID || booking.paymentStatus === PaymentStatus.REFUNDED) &&
      booking.paymentIntentId === paymentIntentId
    if (!paymentIntentId || recorded) return { ...outcome, newlyConfirmed: false }
    await flagUnexpectedPayment(tx, booking, paymentIntentId, amount)
    return { ...outcome, newlyConfirmed: false, unexpectedPayment: true }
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

  return { ...outcome, newlyConfirmed: true }
}

type ConfirmResult =
  | { kind: 'matched'; outcome: ConfirmOutcome }
  | { kind: 'unmatched'; paymentIntentId: string }

/**
 * Check-and-update in one statement on the caller's transaction: the booking moves
 * PENDING → CONFIRMED/PAID only if it is still PENDING.
 *
 * The booking is found by its stored PaymentIntent. If none has it, the event's
 * `metadata.bookingId` is the fallback, but only for a booking that has no PaymentIntent
 * stored yet (it then gets this one). A booking holding a different PaymentIntent is never
 * confirmed from this event: the owner is told and the event acknowledged.
 * When no booking matches at all the result is `unmatched`: the caller classifies it as a
 * permanent failure (never a 500 retry storm).
 */
async function confirmInTransaction(
  tx: Prisma.TransactionClient,
  paymentIntentId: string,
  metadataBookingId?: string,
  amount?: number,
): Promise<ConfirmResult> {
  const { count } = await tx.booking.updateMany({
    where: { paymentIntentId, status: BookingStatus.PENDING },
    data: { status: BookingStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID },
  })

  const booking = await tx.booking.findFirst({
    where: { paymentIntentId },
    select: CONFIRM_BOOKING_SELECT,
  })
  if (booking) return { kind: 'matched', outcome: await finishConfirmation(tx, count, booking, paymentIntentId, amount) }

  const hinted = metadataBookingId
    ? await tx.booking.findFirst({ where: { id: metadataBookingId }, select: CONFIRM_BOOKING_SELECT })
    : null
  if (!hinted) return { kind: 'unmatched', paymentIntentId }

  if (hinted.paymentIntentId !== null) {
    await flagUnexpectedPayment(tx, hinted, paymentIntentId, amount)
    return {
      kind: 'matched',
      outcome: { bookingId: hinted.id, ownerId: hinted.property.ownerId, newlyConfirmed: false, unexpectedPayment: true },
    }
  }

  const adopted = await tx.booking.updateMany({
    where: { id: hinted.id, paymentIntentId: null, status: BookingStatus.PENDING },
    data: { status: BookingStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID, paymentIntentId },
  })
  return { kind: 'matched', outcome: await finishConfirmation(tx, adopted.count, hinted, paymentIntentId, amount) }
}

/** Same conditional PENDING → CONFIRMED/PAID update for a booking that owes nothing (no PaymentIntent). */
async function confirmFreeInTransaction(
  tx: Prisma.TransactionClient,
  bookingId: string,
): Promise<ConfirmOutcome> {
  const { count } = await tx.booking.updateMany({
    where: { id: bookingId, status: BookingStatus.PENDING },
    data: { status: BookingStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID },
  })
  const booking = await tx.booking.findFirst({ where: { id: bookingId }, select: CONFIRM_BOOKING_SELECT })
  if (!booking) throw new Error(`Booking not found: ${bookingId}`)
  if (count === 0 && booking.status !== BookingStatus.CONFIRMED) {
    throw new BookingNotPayableError(`a booking with status ${booking.status}`)
  }
  return finishConfirmation(tx, count, booking, null)
}

/**
 * Emails + push after a confirmation commits. Best-effort (L13 R3-002/R4-004, L14
 * R3-003/R4-002): a failure here — including the booking read below — is only logged.
 * It must never turn an already-committed confirmation (webhook or free checkout) into
 * a 500: on a webhook retry the event id is already recorded, so a failure would mean
 * the effects are skipped forever anyway.
 */
async function dispatchConfirmationEffects({ bookingId, ownerId }: ConfirmOutcome): Promise<void> {
  try {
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
  } catch (error) {
    logError('paymentService confirmation effects', error, { bookingId })
  }
}

/** Best-effort, like the confirmation emails: the in-app notification is already committed. */
async function emailUnexpectedPayment(bookingId: string, amount: number): Promise<void> {
  try {
    const booking = await db.booking.findUnique({ where: { id: bookingId }, select: EMAIL_BOOKING_SELECT })
    if (booking) await sendUnexpectedPaymentToOwner(booking, amount)
  } catch (error) {
    logError('paymentService unexpected payment email', error, { bookingId })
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
  const result = await db.$transaction((tx) => confirmInTransaction(tx, paymentIntentId))
  if (result.kind === 'unmatched') {
    throw new Error(`Booking not found for paymentIntentId: ${paymentIntentId}`)
  }
  if (result.outcome.newlyConfirmed) await dispatchConfirmationEffects(result.outcome)

  return db.booking.findUnique({
    where: { id: result.outcome.bookingId },
    select: PAYMENT_BOOKING_SELECT,
  })
}

// ─── Abandoned holds ─────────────────────────────────────────────────────────

const HOLD_GRACE_MINUTES = 15
const SWEEP_BATCH_SIZE = 20

/**
 * Makes the PaymentIntent unpayable. False when money was taken or is on its way.
 * Throws on any Stripe error, including a cancel that lost to a successful payment.
 */
async function voidPaymentIntent(stripe: Stripe, paymentIntentId: string): Promise<boolean> {
  const existing = await stripe.paymentIntents.retrieve(paymentIntentId)
  if (existing.status === 'canceled') return true
  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) return false
  const cancelled = await stripe.paymentIntents.cancel(paymentIntentId)
  return cancelled.status === 'canceled'
}

/**
 * Cancels unpaid online holds whose deadline passed more than the grace period ago, freeing
 * their dates and coupon. Stripe goes first: a booking is only released once it can no longer
 * be paid. Safe to run concurrently with itself and with the webhook.
 */
export async function releaseAbandonedHolds(now = new Date()) {
  const abandoned = {
    status: BookingStatus.PENDING,
    paymentStatus: PaymentStatus.UNPAID,
    source: BookingSource.WEBSITE,
    expiresAt: { lt: new Date(now.getTime() - HOLD_GRACE_MINUTES * 60 * 1000) },
  }
  const holds = await db.booking.findMany({
    where: abandoned,
    orderBy: { updatedAt: 'asc' },
    take: SWEEP_BATCH_SIZE,
    select: { id: true, paymentIntentId: true },
  })

  const counts = { released: 0, kept: 0, failed: 0 }
  // Sends a hold that stays to the back of the queue, so it cannot starve the batch
  const postpone = (id: string) =>
    db.booking
      .updateMany({ where: { id, status: BookingStatus.PENDING }, data: { updatedAt: new Date() } })
      .catch((error: unknown) => logError('paymentService sweep', error, { bookingId: id }))

  for (const { id, paymentIntentId } of holds) {
    try {
      if (paymentIntentId) {
        const stripe = getStripe({ timeout: 5000, maxNetworkRetries: 0 })
        if (!(await voidPaymentIntent(stripe, paymentIntentId))) {
          counts.kept++
          await postpone(id)
          continue
        }
      }
      const released = await db.$transaction(async (tx) => {
        if (!(await cancelPendingReservation(tx, id, { ...abandoned, paymentIntentId }))) return false
        await releaseCouponUsage(tx, id)
        return true
      })
      if (released) counts.released++
    } catch (error) {
      counts.failed++
      logError('paymentService sweep', error, { bookingId: id, paymentIntentId })
      await postpone(id)
    }
  }
  return counts
}
