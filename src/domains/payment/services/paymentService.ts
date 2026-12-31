import Stripe from 'stripe'
import { after } from 'next/server'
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
import {
  getStripe,
  isStripePermissionError,
  isStripeResourceMissing,
  matchesBookingPrice,
  retrieveWithRefund,
  SETTLING_PAYMENT_INTENT_STATUSES,
  sweepStripe,
  voidPaymentIntent,
} from '@/domains/payment/services/paymentIntentService'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { logError } from '@/shared/lib/logger'
import {
  EMAIL_BOOKING_SELECT,
  sendNewBookingNotificationToOwner,
  sendUnexpectedPaymentToOwner,
} from '@/domains/notification/services/emailService'
import {
  markConfirmationOwed,
  queueBookingConfirmation,
  sendAccessIfDue,
  sendBookingConfirmation,
} from '@/domains/notification/services/guestMessageService'
import { createInvoiceJob } from '@/domains/invoicing/services/invoiceJobService'
import {
  notifyPartialRefund,
  syncInvoiceWithBooking,
} from '@/domains/invoicing/services/invoiceCancellationService'
import { processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'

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
  // Fails fast: a redemption counts as in flight for only COUPON_SETTLE_MS
  const stripe = sweepStripe()
  // Check the PaymentIntent's status first (L13 R3-004, L14 R4-003): money that was
  // taken or is on its way is never freed (zero-price cancel) nor moved.
  const existing = await stripe.paymentIntents.retrieve(paymentIntentId)
  if (SETTLING_PAYMENT_INTENT_STATUSES.has(existing.status)) {
    // Checkout may have set this very amount already and the guest paid it: the coupon stands
    if (finalPrice > 0 && existing.amount === toStripeAmount(finalPrice)) return
    throw new PaymentInProgressError()
  }
  if (finalPrice === 0) {
    // Only a still-updatable PaymentIntent can be cancelled; a canceled/missing state
    // would make Stripe reject the call. Let a resource_missing retrieval error propagate
    // (same class of failure the cancel/update used to raise).
    if (UPDATABLE_PAYMENT_INTENT_STATUSES.has(existing.status)) {
      await stripe.paymentIntents.cancel(paymentIntentId)
    }
    return
  }
  const amount = toStripeAmount(finalPrice)
  try {
    await stripe.paymentIntents.update(paymentIntentId, { amount })
  } catch (error) {
    // A timed-out update may have landed and been paid: rolling the coupon back would flag a correct payment
    const current = await stripe.paymentIntents.retrieve(paymentIntentId)
    if (!SETTLING_PAYMENT_INTENT_STATUSES.has(current.status) || current.amount !== amount) throw error
  }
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

const MAX_PRICE_ATTEMPTS = 3

/** The longest a payment confirmation waits for its emails; the rest is left to the cron. */
const EMAIL_WAIT_MS = 5_000

/** Waits for `work` until `deadline`. It is not cancelled: its claims keep the cron from doubling it. */
async function waitUntilDeadline(work: Promise<void>, deadline: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const finished = await Promise.race([
    work.then(() => true),
    new Promise<false>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, deadline - Date.now()), false)
    }),
  ])
  clearTimeout(timer)
  if (finished) return
  try {
    // Keeps a serverless function alive until the sends end
    after(work)
  } catch {
    // Outside a request there is nothing to keep alive
  }
}

/** A coupon may be applied or rolled back while the amount is being set: no secret leaves until both agree. */
async function isCurrentPrice(bookingId: string, amount: number): Promise<boolean> {
  const current = await db.booking.findUnique({
    where: { id: bookingId },
    select: { totalPrice: true, discountAmount: true },
  })
  return !!current && toStripeAmount(getFinalPrice(current)) === amount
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
  attempt = 1,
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
    const outcome = await db.$transaction((tx) => confirmFreeInTransaction(tx, booking))
    // Best-effort (L14 R3-003/R4-002): the booking is already confirmed and committed;
    // a failure in the effects is only logged, never surfaced as an error here.
    if (outcome.newlyConfirmed) await dispatchConfirmationEffects(outcome)
    return { confirmedWithoutPayment: true, bookingId: booking.id, confirmationCode: booking.confirmationCode }
  }

  if (isBelowStripeMinimum(finalPrice)) throw new BelowMinimumAmountError()

  const stripe = getStripe()
  const amount = toStripeAmount(finalPrice)

  const retry = () => createCheckoutSession(bookingId, successUrl, cancelUrl, termsAccepted, attempt + 1)
  const verified = async (session: { clientSecret: string; paymentIntentId: string }) => {
    if (await isCurrentPrice(booking.id, amount)) return session
    if (attempt >= MAX_PRICE_ATTEMPTS) throw new Error('The price changed while preparing the payment')
    return retry()
  }

  if (booking.paymentIntentId) {
    const reused = await reusePaymentIntent(stripe, booking.paymentIntentId, amount)
    if (reused) return verified(reused)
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
    return retry()
  }

  return verified({
    clientSecret: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id,
  })
}

// ─── Webhook processing (S6) ─────────────────────────────────────────────────

/**
 * Inserts a marker once. False when it already exists: an event already processed, or an
 * alert already raised. Runs on the caller's transaction, so a failure rolls the marker
 * back and the work is done again on the retry.
 */
async function claimOnce(tx: Prisma.TransactionClient, id: string, type: string): Promise<boolean> {
  const { count } = await tx.processedStripeEvent.createMany({
    data: [{ id, type }],
    skipDuplicates: true,
  })
  return count === 1
}

/**
 * Processes an already-verified Stripe event, at most once per event id.
 * Call this after constructEvent succeeds — signature verification is the caller's responsibility.
 *
 * Handles:
 *   - payment_intent.succeeded → confirms a PENDING booking; money that cannot confirm one is flagged
 *   - charge.refunded → a full refund marks the payment REFUNDED; a partial one only warns about the
 *     invoice. Neither cancels the booking or frees its dates.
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
      // A late event may describe money the host has since given back: it confirms nothing
      if (await isRefunded(paymentIntent.id)) break
      await applySucceededPayment(paymentIntent, event)
      break
    }

    case 'charge.refunded':
      await applyRefund(event.data.object as Stripe.Charge, event)
      break

    default:
      // Ignore unhandled event types
      break
  }
}

/** A refund of a PaymentIntent that no booking holds changes nothing. */
async function applyRefund(charge: Stripe.Charge, event: Stripe.Event): Promise<void> {
  const intent = charge.payment_intent
  const paymentIntentId = typeof intent === 'string' ? intent : intent?.id
  if (!paymentIntentId) return
  await db.$transaction(async (tx) => {
    if (!(await claimOnce(tx, event.id, event.type))) return
    const booking = await tx.booking.findFirst({ where: { paymentIntentId }, select: { id: true } })
    if (!booking) return
    if (!charge.refunded) {
      await notifyPartialRefund(tx, booking.id, charge.amount_refunded)
      return
    }
    await claimOnce(tx, refundMarker(paymentIntentId), 'refund_recorded')
    await tx.booking.updateMany({
      where: { id: booking.id, paymentIntentId },
      data: { paymentStatus: PaymentStatus.REFUNDED },
    })
    await syncInvoiceWithBooking(tx, booking.id)
  })
}

/** Written when charge.refunded reports a full refund: proof for a key that may not read charges. */
const refundMarker = (paymentIntentId: string) => `refunded:${paymentIntentId}`

async function refundRecorded(client: Prisma.TransactionClient, paymentIntentId: string): Promise<boolean> {
  return !!(await client.processedStripeEvent.findUnique({ where: { id: refundMarker(paymentIntentId) } }))
}

/** False too when the key may not read charges: unknown must not block a paid booking. */
async function isRefunded(paymentIntentId: string): Promise<boolean> {
  try {
    return (await retrieveWithRefund(sweepStripe(), paymentIntentId)).refunded
  } catch (error) {
    if (!isStripePermissionError(error)) throw error
    logError('paymentService refund unknown', error, { paymentIntentId })
    return false
  }
}

/** The one path for taken money, whether the webhook or the sweep found it. */
async function applySucceededPayment(
  paymentIntent: Stripe.PaymentIntent,
  event?: Stripe.Event,
  runDeadline = Infinity,
): Promise<void> {
  const result = await db.$transaction(async (tx) => {
    if (event && !(await claimOnce(tx, event.id, event.type))) return null
    const confirmation = await confirmInTransaction(tx, paymentIntent.id, paymentIntent.metadata?.bookingId, {
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
    })
    if (confirmation.kind === 'unmatched') await alertUnmatchedPayment(tx, paymentIntent)
    return confirmation
  })
  // Unmatched is permanent: it is acknowledged, never a 500 retry storm
  if (result?.kind !== 'matched') return
  const deadline = Math.min(Date.now() + EMAIL_WAIT_MS, runDeadline)
  // The hold sweep (no event) runs in routes too short for invoicing: the invoices cron takes over
  if (result.outcome.newlyConfirmed) await dispatchConfirmationEffects(result.outcome, deadline, Boolean(event))
  if (result.outcome.unexpectedPayment) {
    await waitUntilDeadline(emailUnexpectedPayment(result.outcome.bookingId, paymentIntent.amount), deadline)
  }
}

/**
 * Tells owner and admins about money, whatever their preferences, once per `key`. Runs on
 * the caller's transaction. False when that alert already went out.
 */
async function alertOnce(
  tx: Prisma.TransactionClient,
  key: string,
  alert: { title: string; message: string; data: Record<string, unknown> },
  ownerId?: string,
): Promise<boolean> {
  if (!(await claimOnce(tx, key, 'payment_alert'))) return false
  await notifyAllOwnerAdmins(
    { type: NotificationType.PAYMENT_RECEIVED, ...alert },
    { ownerId, client: tx, mandatory: true },
  )
  return true
}

const euros = (cents?: number) => (typeof cents === 'number' ? `€${(cents / 100).toFixed(2)}` : 'um valor')

/** A succeeded payment matching no booking by PaymentIntent id nor metadata: retrying can never fix it. */
async function alertUnmatchedPayment(tx: Prisma.TransactionClient, paymentIntent: Stripe.PaymentIntent): Promise<void> {
  logError(
    'paymentService webhook',
    new Error('payment succeeded for a PaymentIntent that matches no booking'),
    { paymentIntentId: paymentIntent.id, amount: paymentIntent.amount, currency: paymentIntent.currency },
  )
  await alertOnce(tx, `alert:${paymentIntent.id}`, {
    title: 'Pagamento sem reserva associada',
    message: `Foi recebido um pagamento de ${euros(paymentIntent.amount)} (${paymentIntent.id}) que não corresponde a nenhuma reserva. Verifique no Stripe.`,
    data: {
      paymentIntentId: paymentIntent.id,
      amount: paymentIntent.amount ?? null,
      currency: paymentIntent.currency ?? null,
    },
  })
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
  totalPrice: true,
  discountAmount: true,
  property: { select: { ownerId: true } },
} as const

type ConfirmBooking = {
  id: string
  status: BookingStatus
  paymentStatus: PaymentStatus
  paymentIntentId: string | null
  confirmationCode: string
  totalPrice: number
  discountAmount: number | null
  property: { ownerId: string }
}

type ReceivedMoney = { amount: number; currency: string }

/** Longer than /api/coupons/apply needs to move the PaymentIntent or roll the coupon back. */
const COUPON_SETTLE_MS = 60_000

/**
 * Whether money that differs from the price really is wrong. Locks the booking and reads it
 * again, so a coupon write or rollback cannot land in between.
 *
 * @throws {Error} While a coupon redemption is in flight: the event is not recorded, so Stripe redelivers it.
 */
async function isSettledMismatch(
  tx: Prisma.TransactionClient,
  bookingId: string,
  money: ReceivedMoney,
): Promise<boolean> {
  await tx.booking.updateMany({
    where: { id: bookingId, status: BookingStatus.PENDING },
    data: { status: BookingStatus.PENDING },
  })
  const current = await tx.booking.findFirst({
    where: { id: bookingId },
    select: { ...CONFIRM_BOOKING_SELECT, couponUsage: { select: { usedAt: true } } },
  })
  if (current && (current.status !== BookingStatus.PENDING || matchesBookingPrice(money, current))) return false
  const usedAt = current?.couponUsage?.usedAt
  if (usedAt && Date.now() - usedAt.getTime() < COUPON_SETTLE_MS) {
    throw new Error('A coupon is being applied to this booking; the payment is checked again later')
  }
  return true
}

/**
 * Money arrived that cannot confirm the booking. The alert joins the caller's transaction,
 * so a failure there makes Stripe (or the next sweep) retry. No automatic refund.
 */
async function flagUnexpectedPayment(
  tx: Prisma.TransactionClient,
  booking: ConfirmBooking,
  paymentIntentId: string,
  amount?: number,
): Promise<boolean> {
  logError('paymentService confirm', new Error('payment succeeded but cannot confirm its booking'), {
    bookingId: booking.id,
    status: booking.status,
    paymentIntentId,
    storedPaymentIntentId: booking.paymentIntentId,
  })
  return alertOnce(
    tx,
    `alert:${paymentIntentId}`,
    {
      title: 'Pagamento inesperado: verificar',
      message: `Foi recebido um pagamento de ${euros(amount)} (${paymentIntentId}) para a reserva ${booking.confirmationCode}, que não pôde ser confirmada com ele. Verifique no Stripe e reembolse o hóspede ou volte a marcar a estadia com ele.`,
      data: { bookingId: booking.id, paymentIntentId, amount: amount ?? null },
    },
    booking.property.ownerId,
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
    const unexpectedPayment = await flagUnexpectedPayment(tx, booking, paymentIntentId, amount)
    return { ...outcome, newlyConfirmed: false, unexpectedPayment }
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
  await markConfirmationOwed(tx, booking.id)
  await createInvoiceJob(tx, booking.id)

  return { ...outcome, newlyConfirmed: true }
}

type ConfirmResult =
  | { kind: 'matched'; outcome: ConfirmOutcome }
  | { kind: 'unmatched'; paymentIntentId: string }

/** The state a confirmation was decided on: it is written only while all of it still holds. */
function asRead(booking: Omit<ConfirmBooking, 'status' | 'confirmationCode' | 'property'>) {
  const { id, paymentStatus, paymentIntentId, totalPrice, discountAmount } = booking
  return { id, status: BookingStatus.PENDING, paymentStatus, paymentIntentId, totalPrice, discountAmount }
}

/**
 * Check-and-update on the caller's transaction: the booking moves PENDING → CONFIRMED/PAID
 * only if it is still as read and, when `money` is given, that is exactly its price in EUR.
 * A booking that changed in between is read and judged again.
 *
 * The booking is found by its stored PaymentIntent. If none has it, the event's
 * `metadata.bookingId` is the fallback, but only for a booking that has no PaymentIntent
 * stored yet (it then gets this one). A booking holding a different PaymentIntent is never
 * confirmed from this one: the owner is told. When no booking matches at all the result is
 * `unmatched`, a permanent failure.
 */
async function confirmInTransaction(
  tx: Prisma.TransactionClient,
  paymentIntentId: string,
  metadataBookingId?: string,
  money?: ReceivedMoney,
): Promise<ConfirmResult> {
  for (let attempt = 1; attempt <= MAX_PRICE_ATTEMPTS; attempt++) {
    const owned = await tx.booking.findFirst({ where: { paymentIntentId }, select: CONFIRM_BOOKING_SELECT })
    const booking =
      owned ??
      (metadataBookingId
        ? await tx.booking.findFirst({ where: { id: metadataBookingId }, select: CONFIRM_BOOKING_SELECT })
        : null)
    if (!booking) return { kind: 'unmatched', paymentIntentId }

    const refuse = async (): Promise<ConfirmResult> => {
      const unexpectedPayment = await flagUnexpectedPayment(tx, booking, paymentIntentId, money?.amount)
      return {
        kind: 'matched',
        outcome: { bookingId: booking.id, ownerId: booking.property.ownerId, newlyConfirmed: false, unexpectedPayment },
      }
    }

    if (!owned && booking.paymentIntentId !== null && booking.paymentIntentId !== paymentIntentId) return refuse()
    if (booking.paymentStatus === PaymentStatus.REFUNDED) {
      // Stripe itself reported the money as given back: nothing to confirm, nothing to tell
      if (await refundRecorded(tx, paymentIntentId)) {
        return {
          kind: 'matched',
          outcome: { bookingId: booking.id, ownerId: booking.property.ownerId, newlyConfirmed: false },
        }
      }
      // Marked by hand, while Stripe does not show it
      return refuse()
    }
    if (money && booking.status === BookingStatus.PENDING && !matchesBookingPrice(money, booking)) {
      if (await isSettledMismatch(tx, booking.id, money)) return refuse()
      continue
    }

    const { count } = await tx.booking.updateMany({
      where: asRead(booking),
      data: {
        status: BookingStatus.CONFIRMED,
        paymentStatus: PaymentStatus.PAID,
        ...(!owned && { paymentIntentId }),
      },
    })
    // Nothing updated: read again, as a concurrent confirmation may have just recorded this payment
    const current =
      count === 0
        ? ((await tx.booking.findFirst({ where: { id: booking.id }, select: CONFIRM_BOOKING_SELECT })) ?? booking)
        : booking
    if (count === 0 && current.status === BookingStatus.PENDING) continue
    return { kind: 'matched', outcome: await finishConfirmation(tx, count, current, paymentIntentId, money?.amount) }
  }
  // Rolls the event claim back, so the payment is judged again later
  throw new Error('The booking kept changing while its payment was being confirmed')
}

/** Same conditional PENDING → CONFIRMED/PAID update for a booking that owes nothing (no PaymentIntent). */
async function confirmFreeInTransaction(
  tx: Prisma.TransactionClient,
  read: Parameters<typeof asRead>[0],
): Promise<ConfirmOutcome> {
  const { count } = await tx.booking.updateMany({
    where: asRead(read),
    data: { status: BookingStatus.CONFIRMED, paymentStatus: PaymentStatus.PAID },
  })
  const booking = await tx.booking.findFirst({ where: { id: read.id }, select: CONFIRM_BOOKING_SELECT })
  if (!booking) throw new Error(`Booking not found: ${read.id}`)
  if (count === 0 && booking.status !== BookingStatus.CONFIRMED) {
    throw new BookingNotPayableError(`a booking with status ${booking.status}`)
  }
  return finishConfirmation(tx, count, booking, null)
}

/**
 * One budget for issuing and delivery after the response. Each longest job fits (60 s, then 55 s),
 * inside the maxDuration of 150 s of the webhook and checkout routes.
 */
const AFTER_RUN_BUDGET_MS = 120_000

/** Best effort once the response is out; the cron takes whatever this leaves. */
function issueInvoiceAfterResponse(bookingId: string): void {
  try {
    after(async () => {
      const filter = { bookingIds: [bookingId], deadline: Date.now() + AFTER_RUN_BUDGET_MS }
      await processInvoiceJobs(filter).catch((error: unknown) =>
        logError('paymentService invoice', error, { bookingId }),
      )
      await processInvoiceDeliveries(filter).catch((error: unknown) =>
        logError('paymentService invoice email', error, { bookingId }),
      )
    })
  } catch {
    // Outside a request (the hold sweep run by hand, tests) there is no response to wait for
  }
}

/**
 * Emails + push after a confirmation commits. Best-effort (L13 R3-002/R4-004, L14
 * R3-003/R4-002): a failure here — including the booking read below — is only logged.
 * It must never turn an already-committed confirmation (webhook or free checkout) into
 * a 500: on a webhook retry the event id is already recorded, so a failure would mean
 * the effects are skipped forever anyway.
 */
async function dispatchConfirmationEffects(
  outcome: ConfirmOutcome,
  deadline = Date.now() + EMAIL_WAIT_MS,
  invoiceNow = true,
): Promise<void> {
  if (invoiceNow) issueInvoiceAfterResponse(outcome.bookingId)
  // Queued first: whatever is not sent in time, the cron finds here
  try {
    await queueBookingConfirmation(outcome.bookingId)
  } catch (error) {
    logError('paymentService confirmation queue', error, { bookingId: outcome.bookingId })
  }
  await waitUntilDeadline(sendConfirmationEffects(outcome), deadline)
}

/** Never rejects. */
async function sendConfirmationEffects({ bookingId, ownerId }: ConfirmOutcome): Promise<void> {
  try {
    const fullBooking = await db.booking.findUnique({
      where: { id: bookingId },
      select: EMAIL_BOOKING_SELECT,
    })
    if (!fullBooking) return

    const results = await Promise.allSettled([
      sendBookingConfirmation(bookingId),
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
    // Booked inside the sending window: the access details go out now
    await sendAccessIfDue({ bookingIds: [bookingId] })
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
/** No hold is started after this, so a run ends inside the route's maxDuration. */
const SWEEP_BUDGET_MS = 40_000

/** A hold whose money is taken or coming: confirm it, or make sure somebody knows. */
async function settleHold(
  bookingId: string,
  paymentIntent: Stripe.PaymentIntent,
  deadline: number,
): Promise<void> {
  if (paymentIntent.status === 'succeeded') {
    await applySucceededPayment(paymentIntent, undefined, deadline)
  } else if (paymentIntent.status === 'requires_capture') {
    await db.$transaction(async (tx) => {
      const booking = await tx.booking.findFirst({ where: { id: bookingId }, select: CONFIRM_BOOKING_SELECT })
      if (!booking) return
      await alertOnce(
        tx,
        `alert:capture:${paymentIntent.id}`,
        {
          title: 'Pagamento autorizado mas não cobrado',
          message: `O pagamento ${paymentIntent.id} da reserva ${booking.confirmationCode} está autorizado mas não foi cobrado. Capture-o ou cancele-o no Stripe.`,
          data: { bookingId, paymentIntentId: paymentIntent.id },
        },
        booking.property.ownerId,
      )
    })
  }
}

/** The sweep still confirms taken money when the key may not read its charge; any other error stands. */
async function succeededWithUnreadableCharge(
  stripe: Stripe,
  paymentIntentId: string,
  error: unknown,
): Promise<Stripe.PaymentIntent> {
  if (!isStripePermissionError(error)) throw error
  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId)
  if (paymentIntent.status !== 'succeeded') throw error
  logError('paymentService refund unknown', error, { paymentIntentId })
  return paymentIntent
}

/**
 * Cancels unpaid online holds whose deadline passed more than the grace period ago, freeing
 * their dates and coupon. Stripe goes first: a booking is only released once it can no longer
 * be paid; one already paid is confirmed. Safe to run concurrently with itself and with the webhook.
 */
export async function releaseAbandonedHolds(now = new Date(), deadline = Date.now() + SWEEP_BUDGET_MS) {
  const abandoned = {
    status: BookingStatus.PENDING,
    // REFUNDED: a hold whose money was given back before it could be confirmed
    paymentStatus: { in: [PaymentStatus.UNPAID, PaymentStatus.REFUNDED] },
    source: BookingSource.WEBSITE,
    expiresAt: { lt: new Date(now.getTime() - HOLD_GRACE_MINUTES * 60 * 1000) },
  }
  const holds = await db.booking.findMany({
    where: abandoned,
    orderBy: { updatedAt: 'asc' },
    take: SWEEP_BATCH_SIZE,
    select: { id: true, paymentIntentId: true },
  })

  // `missing`: Stripe does not know the PaymentIntent. The hold stays, as a wrong key must never cancel bookings.
  const counts = { released: 0, kept: 0, failed: 0, missing: 0 }
  // Sends a hold that stays to the back of the queue, so it cannot starve the batch
  const postpone = (id: string) =>
    db.booking
      .updateMany({ where: { id, status: BookingStatus.PENDING }, data: { updatedAt: new Date() } })
      .catch((error: unknown) => logError('paymentService sweep', error, { bookingId: id }))

  for (const { id, paymentIntentId } of holds) {
    if (Date.now() >= deadline) break
    try {
      let settling: Awaited<ReturnType<typeof voidPaymentIntent>> = null
      // A stored REFUNDED may have been set by hand: Stripe decides whether the intent is done with
      if (paymentIntentId) {
        const stripe = sweepStripe()
        settling = await voidPaymentIntent(stripe, paymentIntentId).catch(async (error: unknown) => {
          if (isStripePermissionError(error) && (await refundRecorded(db, paymentIntentId))) return 'refunded'
          return succeededWithUnreadableCharge(stripe, paymentIntentId, error)
        })
        if (settling && settling !== 'refunded') {
          await settleHold(id, settling, deadline)
          counts.kept++
          await postpone(id)
          continue
        }
      }
      const released = await db.$transaction(async (tx) => {
        if (!(await cancelPendingReservation(tx, id, { ...abandoned, paymentIntentId }))) return false
        if (settling === 'refunded') {
          await tx.booking.updateMany({ where: { id }, data: { paymentStatus: PaymentStatus.REFUNDED } })
        }
        await releaseCouponUsage(tx, id)
        return true
      })
      if (released) counts.released++
    } catch (error) {
      counts[isStripeResourceMissing(error) ? 'missing' : 'failed']++
      logError('paymentService sweep', error, { bookingId: id, paymentIntentId })
      await postpone(id)
    }
  }
  return counts
}
