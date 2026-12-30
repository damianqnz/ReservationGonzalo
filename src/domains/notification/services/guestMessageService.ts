import { randomUUID } from 'node:crypto'
import {
  BookingMessageKind,
  BookingMessageStatus,
  BookingMessageTrigger,
  BookingStatus,
  NotificationType,
  PaymentStatus,
  type Prisma,
} from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import {
  accessRelease,
  DEFAULT_CHECK_IN_TIME,
  guestStayState,
  stayInstant,
} from '@/domains/booking/lib/accessRelease'
import { canRetry, isInFlight, JUST_SENT_MS } from '@/domains/notification/lib/messagePolicy'
import type { SendFailureReason } from '@/domains/notification/lib/sendFailure'
import {
  EMAIL_BOOKING_SELECT,
  EMAIL_TIMEOUT_MS,
  sendAccessMissingToOwner,
  sendCheckInInstructionsToGuest,
  sendCheckInReminderToGuest,
  sendReviewInvitationToGuest,
} from '@/domains/notification/services/emailService'
import { createNotification } from '@/domains/notification/services/notificationService'
import { missingAccessData } from '@/domains/property/lib/accessData'
import type { EmailResult } from '@/domains/notification/types'

// The single place that decides which guest message goes to whom, and records it in
// booking_messages: claimed before sending, SENT only once Resend accepted it.

const { ACCESS_DETAILS, CHECK_IN_REMINDER, REVIEW_INVITATION, ACCESS_MISSING_ALERT } = BookingMessageKind
const { PENDING, SENT, FAILED } = BookingMessageStatus

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
/** The longest a host can set, plus the daily backup's look-ahead. */
const CANDIDATE_DAYS = 9

const BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  guestName: true,
  guestEmail: true,
  guestLocale: true,
  status: true,
  paymentStatus: true,
  checkIn: true,
  checkOut: true,
  propertyId: true,
  room: { select: { name: true } },
  property: {
    select: {
      title: true,
      checkInTime: true,
      checkOutTime: true,
      accessAutoSend: true,
      accessSendHoursBefore: true,
      accessCode: true,
      wifiName: true,
      wifiPassword: true,
      floor: true,
      accessInstructions: true,
      contactPhone: true,
    },
  },
} satisfies Prisma.BookingSelect

type MessageBooking = Prisma.BookingGetPayload<{ select: typeof BOOKING_SELECT }>

const findBooking = (id: string) => db.booking.findUnique({ where: { id }, select: BOOKING_SELECT })

// ─── Claim and record ────────────────────────────────────────────────────────

const CLAIM_SELECT = { id: true, attempts: true } as const
type Claim = { id: string; attempts: number }

/** Serialises the decisions about one booking's messages, so two runs never both claim. */
async function lockMessages(tx: Prisma.TransactionClient, bookingId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-message:${bookingId}`}))`
}

/** The right to send an automatic message, or null when it is sent, being sent or not yet retryable. */
async function claimAuto(
  bookingId: string,
  kind: BookingMessageKind,
  dedupeKey: string,
  now: Date,
): Promise<Claim | null> {
  return db.$transaction(async (tx) => {
    await lockMessages(tx, bookingId)
    const rows = await tx.bookingMessage.findMany({ where: { bookingId, kind } })
    if (rows.some((row) => row.status === SENT || isInFlight(row, now))) return null
    const row = rows.find((r) => r.dedupeKey === dedupeKey)
    if (!row) {
      return tx.bookingMessage.create({
        data: {
          bookingId,
          kind,
          dedupeKey,
          trigger: BookingMessageTrigger.AUTO,
          attempts: 1,
          createdAt: now,
          updatedAt: now,
        },
        select: CLAIM_SELECT,
      })
    }
    if (!canRetry(row, now)) return null
    return tx.bookingMessage.update({
      where: { id: row.id },
      data: { status: PENDING, attempts: { increment: 1 }, updatedAt: now },
      select: CLAIM_SELECT,
    })
  })
}

/** A host send is always a new row; only an ongoing or just finished one refuses it (double click). */
async function claimManual(bookingId: string, now: Date): Promise<Claim | 'IN_PROGRESS' | 'JUST_SENT'> {
  return db.$transaction(async (tx) => {
    await lockMessages(tx, bookingId)
    const rows = await tx.bookingMessage.findMany({ where: { bookingId, kind: ACCESS_DETAILS } })
    if (rows.some((row) => isInFlight(row, now))) return 'IN_PROGRESS' as const
    if (rows.some((row) => row.sentAt && now.getTime() - row.sentAt.getTime() < JUST_SENT_MS)) {
      return 'JUST_SENT' as const
    }
    return tx.bookingMessage.create({
      data: {
        bookingId,
        kind: ACCESS_DETAILS,
        dedupeKey: `manual:${randomUUID()}`,
        trigger: BookingMessageTrigger.MANUAL,
        attempts: 1,
        createdAt: now,
        updatedAt: now,
      },
      select: CLAIM_SELECT,
    })
  })
}

/**
 * Sends under a claim and records the outcome. `send` re-reads the booking and returns null
 * when it must no longer receive the message: the claim is then withdrawn.
 */
async function sendClaimed(
  claim: Claim,
  now: Date,
  send: (idempotencyKey: string) => Promise<EmailResult | null>,
): Promise<EmailResult | null> {
  const mine = { id: claim.id, attempts: claim.attempts, status: PENDING }
  let result: EmailResult | null
  try {
    result = await send(`booking-message/${claim.id}`)
  } catch (error) {
    logError('guestMessages send', error, { messageId: claim.id })
    result = { success: false, reason: 'UNKNOWN' }
  }

  if (!result) {
    await db.bookingMessage.deleteMany({ where: mine })
  } else if (result.success) {
    await db.bookingMessage.updateMany({
      where: { id: claim.id },
      data: { status: SENT, sentAt: now, failureReason: null, updatedAt: now },
    })
  } else {
    await db.bookingMessage.updateMany({
      where: mine,
      data: { status: FAILED, failureReason: result.reason ?? 'UNKNOWN', updatedAt: now },
    })
  }
  return result
}

// ─── Access details ──────────────────────────────────────────────────────────

/**
 * Whether the automatic email is due now. `lookaheadMs` also takes a check-in that is closer than
 * that, for a run whose next chance would come after the guest arrived.
 */
function isAccessDue(booking: MessageBooking, now: Date, lookaheadMs: number): boolean {
  const { property } = booking
  const release = accessRelease(
    {
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      checkInTime: property.checkInTime,
      checkOutTime: property.checkOutTime,
      autoSend: property.accessAutoSend,
      hoursBefore: property.accessSendHoursBefore,
      sent: false,
    },
    now,
  )
  if (release.released) return release.releaseAt !== null
  if (release.reason !== 'SCHEDULED') return false
  const arrival = stayInstant(booking.checkIn, property.checkInTime, DEFAULT_CHECK_IN_TIME)
  return arrival.getTime() - now.getTime() < lookaheadMs
}

function sendAccessEmail(booking: MessageBooking, idempotencyKey: string) {
  const { property } = booking
  return sendCheckInInstructionsToGuest(
    booking,
    {
      guestName: booking.guestName,
      propertyTitle: property.title,
      unitName: booking.room?.name ?? property.title,
      accessCode: property.accessCode,
      wifiName: property.wifiName,
      wifiPassword: property.wifiPassword,
      floor: property.floor,
      accessInstructions: property.accessInstructions,
      contactPhone: property.contactPhone,
    },
    idempotencyKey,
  )
}

/** Once per booking: an in-app notification and an email to the owner. */
async function alertMissingAccess(booking: MessageBooking, now: Date) {
  const claim = await claimAuto(booking.id, ACCESS_MISSING_ALERT, 'missing', now)
  if (!claim) return
  await sendClaimed(claim, now, async (key) => {
    if (claim.attempts === 1) {
      try {
        await createNotification({
          type: NotificationType.CHECK_IN_REMINDER,
          title: 'Faltam os dados de acesso',
          message: `${booking.guestName} espera o código e as instruções de ${booking.property.title} (reserva ${booking.confirmationCode}). Preencha a secção Acesso do alojamento.`,
          data: { bookingId: booking.id },
        })
      } catch (error) {
        logError('guestMessages missingAccess', error, { bookingId: booking.id })
      }
    }
    const email = await db.booking.findUnique({ where: { id: booking.id }, select: EMAIL_BOOKING_SELECT })
    return email ? sendAccessMissingToOwner(email, booking.propertyId, key) : null
  })
}

export interface DueFilter {
  now?: Date
  /** Also send for check-ins closer than this: the daily backup uses it */
  lookaheadMs?: number
  /** No send is started that could outlive this instant (epoch ms) */
  deadline?: number
  bookingIds?: string[]
  propertyId?: string
}

export interface DueCounts {
  sent: number
  failed: number
  /** Bookings due whose property lacks the data to send */
  missing: number
}

/** Sends every access email that is due. Safe to run repeatedly and concurrently. */
export async function sendDueAccessDetails(filter: DueFilter = {}): Promise<DueCounts> {
  const { now = new Date(), lookaheadMs = 0, deadline, bookingIds, propertyId } = filter
  const counts: DueCounts = { sent: 0, failed: 0, missing: 0 }
  const candidates = await db.booking.findMany({
    where: {
      ...(bookingIds && { id: { in: bookingIds } }),
      ...(propertyId && { propertyId }),
      status: BookingStatus.CONFIRMED,
      paymentStatus: PaymentStatus.PAID,
      checkIn: { lte: new Date(now.getTime() + CANDIDATE_DAYS * DAY_MS) },
      checkOut: { gte: new Date(now.getTime() - 2 * DAY_MS) },
      property: { accessAutoSend: true },
      messages: { none: { kind: ACCESS_DETAILS, status: SENT } },
    },
    orderBy: { checkIn: 'asc' },
    select: BOOKING_SELECT,
  })

  for (const candidate of candidates) {
    if (deadline && Date.now() + EMAIL_TIMEOUT_MS > deadline) break
    if (!isAccessDue(candidate, now, lookaheadMs)) continue
    try {
      if (missingAccessData(candidate.property).length) {
        counts.missing++
        await alertMissingAccess(candidate, now)
        continue
      }
      const claim = await claimAuto(candidate.id, ACCESS_DETAILS, 'access', now)
      if (!claim) continue
      const result = await sendClaimed(claim, now, async (key) => {
        // Read again: cancelled, refunded or changed since the list was made
        const booking = await findBooking(candidate.id)
        if (!booking || !isAccessDue(booking, now, lookaheadMs)) return null
        return missingAccessData(booking.property).length ? null : sendAccessEmail(booking, key)
      })
      if (result) counts[result.success ? 'sent' : 'failed']++
    } catch (error) {
      counts.failed++
      logError('guestMessages access', error, { bookingId: candidate.id })
    }
  }
  return counts
}

/** For the moments that can make details due at once; never fails its caller. */
export async function sendAccessIfDue(filter: DueFilter): Promise<void> {
  try {
    await sendDueAccessDetails(filter)
  } catch (error) {
    logError('guestMessages sendAccessIfDue', error, { propertyId: filter.propertyId })
  }
}

export type ManualRefusal =
  | 'NOT_FOUND'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'PAST'
  | 'PENDING'
  | 'MISSING_DATA'
  | 'UNPAID_CONFIRM_REQUIRED'
  | 'IN_PROGRESS'
  | 'JUST_SENT'

export type ManualSendResult =
  | { ok: true; sentAt: Date }
  | { ok: false; code: ManualRefusal }
  | { ok: false; code: 'SEND_FAILED'; reason: SendFailureReason }

function manualRefusal(booking: MessageBooking, confirmUnpaid: boolean, now: Date): ManualRefusal | null {
  const state = guestStayState({ ...booking, checkOutTime: booking.property.checkOutTime }, now)
  if (state === 'cancelled') return 'CANCELLED'
  if (state === 'refunded') return 'REFUNDED'
  if (state === 'past' || state === 'noShow') return 'PAST'
  if (state === 'pending') return 'PENDING'
  if (missingAccessData(booking.property).length) return 'MISSING_DATA'
  if (booking.paymentStatus !== PaymentStatus.PAID && !confirmUnpaid) return 'UNPAID_CONFIRM_REQUIRED'
  return null
}

/** The host's send or resend. The caller has already checked that they own the booking. */
export async function sendAccessManually(
  bookingId: string,
  { confirmUnpaid = false, now = new Date() }: { confirmUnpaid?: boolean; now?: Date } = {},
): Promise<ManualSendResult> {
  const found = await findBooking(bookingId)
  if (!found) return { ok: false, code: 'NOT_FOUND' }
  const refused = manualRefusal(found, confirmUnpaid, now)
  if (refused) return { ok: false, code: refused }

  const claim = await claimManual(bookingId, now)
  if (typeof claim === 'string') return { ok: false, code: claim }

  let late: ManualRefusal = 'NOT_FOUND'
  const result = await sendClaimed(claim, now, async (key) => {
    const booking = await findBooking(bookingId)
    if (!booking) return null
    const refusedNow = manualRefusal(booking, confirmUnpaid, now)
    if (!refusedNow) return sendAccessEmail(booking, key)
    late = refusedNow
    return null
  })
  if (!result) return { ok: false, code: late }
  if (result.success) return { ok: true, sentAt: now }
  return { ok: false, code: 'SEND_FAILED', reason: result.reason ?? 'UNKNOWN' }
}

// ─── Reminder and review ─────────────────────────────────────────────────────

export type MessageOutcome = 'sent' | 'failed' | 'skipped'

async function sendOnce(
  bookingId: string,
  kind: BookingMessageKind,
  dedupeKey: string,
  now: Date,
  allowed: (booking: MessageBooking) => Promise<boolean> | boolean,
  email: typeof sendCheckInReminderToGuest,
): Promise<MessageOutcome> {
  const due = async () => {
    const booking = await findBooking(bookingId)
    return booking !== null && (await allowed(booking))
  }
  if (!(await due())) return 'skipped'
  const claim = await claimAuto(bookingId, kind, dedupeKey, now)
  if (!claim) return 'skipped'
  const result = await sendClaimed(claim, now, async (key) => {
    if (!(await due())) return null
    const booking = await db.booking.findUnique({ where: { id: bookingId }, select: EMAIL_BOOKING_SELECT })
    return booking ? email(booking, undefined, key) : null
  })
  if (!result) return 'skipped'
  return result.success ? 'sent' : 'failed'
}

/** True when the access email has told, or is going to tell, this guest about the arrival. */
async function accessEmailCovers(booking: MessageBooking): Promise<boolean> {
  const automatic =
    booking.property.accessAutoSend &&
    booking.paymentStatus === PaymentStatus.PAID &&
    missingAccessData(booking.property).length === 0
  if (automatic) return true
  const sent = await db.bookingMessage.count({
    where: { bookingId: booking.id, kind: ACCESS_DETAILS, status: SENT },
  })
  return sent > 0
}

export function sendGuestReminder(bookingId: string, now = new Date()): Promise<MessageOutcome> {
  return sendOnce(
    bookingId,
    CHECK_IN_REMINDER,
    'reminder',
    now,
    async (booking) => booking.status === BookingStatus.CONFIRMED && !(await accessEmailCovers(booking)),
    sendCheckInReminderToGuest,
  )
}

export function sendReviewInvitation(bookingId: string, now = new Date()): Promise<MessageOutcome> {
  return sendOnce(
    bookingId,
    REVIEW_INVITATION,
    'review',
    now,
    (booking) =>
      booking.status === BookingStatus.COMPLETED && booking.paymentStatus !== PaymentStatus.REFUNDED,
    sendReviewInvitationToGuest,
  )
}
