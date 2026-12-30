import { accessRelease, autoAccessMayStart, guestStayState, stayDay } from '@/domains/booking/lib/accessRelease'
import { GUEST_LINK_DAYS_AFTER_CHECKOUT } from '@/domains/booking/services/guestLink'
import { isInFlight } from '@/domains/notification/lib/messagePolicy'
import type { SendFailureReason } from '@/domains/notification/lib/sendFailure'
import { missingAccessData, type AccessData, type MissingAccess } from '@/domains/property/lib/accessData'

interface MessageRow {
  kind: string
  trigger: string
  status: string
  failureReason: string | null
  sentAt: Date | null
  updatedAt: Date
}

/** The guest emails, besides the access details, that the host can send again. */
export type GuestEmailKind = 'BOOKING_CONFIRMATION' | 'CHECK_IN_REMINDER' | 'REVIEW_INVITATION'

interface EmailDueBooking {
  status: string
  paymentStatus: string
  checkIn: Date
  checkOut: Date
  property: AccessData & { checkOutTime: string; accessAutoSend: boolean }
}

/** True when the access email has told, or is going to tell, this guest about the arrival. */
export function accessEmailCovers(
  booking: Pick<EmailDueBooking, 'paymentStatus' | 'property'>,
  accessSent: boolean,
): boolean {
  const { property } = booking
  const automatic =
    property.accessAutoSend && booking.paymentStatus === 'PAID' && missingAccessData(property).length === 0
  return automatic || accessSent
}

/** Whether an email still says something true if the host sends it now. */
export function isEmailDue(
  kind: GuestEmailKind,
  booking: EmailDueBooking,
  accessSent: boolean,
  now: Date,
): boolean {
  if (booking.paymentStatus === 'REFUNDED') return false
  if (kind === 'REVIEW_INVITATION') return booking.status === 'COMPLETED'
  const state = guestStayState({ ...booking, checkOutTime: booking.property.checkOutTime }, now)
  if (kind === 'BOOKING_CONFIRMATION') return state === 'confirmed'
  // The reminder says "tomorrow"
  return (
    booking.status === 'CONFIRMED' &&
    booking.checkIn >= stayDay(now, 1) &&
    booking.checkIn < stayDay(now, 2) &&
    !accessEmailCovers(booking, accessSent)
  )
}

/** The signed booking link can be shared while it still opens the booking. */
export function canShareBookingLink(
  booking: Pick<EmailDueBooking, 'status' | 'paymentStatus' | 'checkOut'>,
  now: Date,
): boolean {
  const expires = booking.checkOut.getTime() + GUEST_LINK_DAYS_AFTER_CHECKOUT * 24 * 60 * 60 * 1000
  return booking.status === 'CONFIRMED' && booking.paymentStatus !== 'REFUNDED' && now.getTime() < expires
}

export interface AccessStatusInput {
  status: string
  paymentStatus: string
  checkIn: Date
  checkOut: Date
  property: AccessData & {
    checkInTime: string
    checkOutTime: string
    accessAutoSend: boolean
    accessSendHoursBefore: number
  }
  messages: MessageRow[]
}

export type AccessRefusal = 'CANCELLED' | 'REFUNDED' | 'PAST' | 'PENDING'

/** What the host is shown about one reservation's access details. Dates are ISO instants. */
export interface AccessSummary {
  sent: { at: string; trigger: 'AUTO' | 'MANUAL' } | null
  /** Set while the latest attempt is a failed one */
  failure: { at: string; reason: SendFailureReason } | null
  sending: boolean
  /** When the automatic email is (or was) due; null when none will go by itself */
  scheduledFor: string | null
  hostSends: boolean
  missing: MissingAccess[]
  refusal: AccessRefusal | null
  unpaid: boolean
  otherFailures: {
    kind: 'CHECK_IN_REMINDER' | 'REVIEW_INVITATION'
    reason: SendFailureReason
    at: string
    resendable: boolean
  }[]
  /** Null when there is no record of the confirmation email: nothing can be claimed about it */
  confirmation: Pick<AccessSummary, 'sent' | 'failure' | 'sending'> | null
  shareLink: boolean
}

const REFUSALS: Record<string, AccessRefusal> = {
  cancelled: 'CANCELLED',
  refunded: 'REFUNDED',
  past: 'PAST',
  noShow: 'PAST',
  pending: 'PENDING',
}

function failureOf(row: MessageRow, now: Date): SendFailureReason | null {
  if (row.status === 'FAILED') return (row.failureReason ?? 'UNKNOWN') as SendFailureReason
  if (row.status === 'PENDING' && !isInFlight({ status: 'PENDING', attempts: 1, updatedAt: row.updatedAt }, now)) {
    return 'INTERRUPTED'
  }
  return null
}

/** The last successful send of one kind of message, and whether the latest attempt is failing. */
function delivery(newestFirst: MessageRow[], kind: string, now: Date) {
  const rows = newestFirst.filter((row) => row.kind === kind)
  const lastSent = rows
    .filter((row) => row.status === 'SENT' && row.sentAt)
    .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())[0]
  const latest = rows[0]
  const reason = latest ? failureOf(latest, now) : null
  return {
    recorded: rows.length > 0,
    sent: lastSent
      ? { at: lastSent.sentAt!.toISOString(), trigger: lastSent.trigger === 'MANUAL' ? ('MANUAL' as const) : ('AUTO' as const) }
      : null,
    failure: latest && reason ? { at: latest.updatedAt.toISOString(), reason } : null,
    sending: latest?.status === 'PENDING' && !reason,
  }
}

export function summariseAccess(booking: AccessStatusInput, now = new Date()): AccessSummary {
  const { property } = booking
  const newestFirst = [...booking.messages].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  const { sent, failure, sending } = delivery(newestFirst, 'ACCESS_DETAILS', now)
  const confirmation = delivery(newestFirst, 'BOOKING_CONFIRMATION', now)
  const state = guestStayState({ ...booking, checkOutTime: property.checkOutTime }, now)
  const refusal = REFUSALS[state] ?? null
  const unpaid = booking.paymentStatus !== 'PAID'
  const stillStarts =
    autoAccessMayStart(booking.checkIn, now) ||
    newestFirst.some(
      (row) => row.kind === 'ACCESS_MISSING_ALERT' || (row.kind === 'ACCESS_DETAILS' && row.trigger === 'AUTO'),
    )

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

  const otherFailures: AccessSummary['otherFailures'] = []
  for (const kind of ['CHECK_IN_REMINDER', 'REVIEW_INVITATION'] as const) {
    const row = newestFirst.find((r) => r.kind === kind)
    const failed = row ? failureOf(row, now) : null
    if (row && failed) {
      const resendable = isEmailDue(kind, booking, sent !== null, now)
      otherFailures.push({ kind, reason: failed, at: row.updatedAt.toISOString(), resendable })
    }
  }

  return {
    sent,
    failure,
    sending,
    scheduledFor: !sent && stillStarts && release.releaseAt ? release.releaseAt.toISOString() : null,
    hostSends: !refusal && !property.accessAutoSend,
    missing: refusal ? [] : missingAccessData(property),
    refusal,
    unpaid,
    otherFailures,
    confirmation: !confirmation.recorded || (refusal && !confirmation.sent)
      ? null
      : {
          sent: confirmation.sent,
          failure: refusal ? null : confirmation.failure,
          sending: !refusal && confirmation.sending,
        },
    shareLink: canShareBookingLink(booking, now),
  }
}
