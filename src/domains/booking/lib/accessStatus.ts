import {
  accessRelease,
  guestStayState,
} from '@/domains/booking/lib/accessRelease'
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
  otherFailures: { kind: 'CHECK_IN_REMINDER' | 'REVIEW_INVITATION'; reason: SendFailureReason; at: string }[]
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

export function summariseAccess(booking: AccessStatusInput, now = new Date()): AccessSummary {
  const { property } = booking
  const newestFirst = [...booking.messages].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  const access = newestFirst.filter((row) => row.kind === 'ACCESS_DETAILS')
  const lastSent = access
    .filter((row) => row.status === 'SENT' && row.sentAt)
    .sort((a, b) => b.sentAt!.getTime() - a.sentAt!.getTime())[0]
  const latest = access[0]
  const reason = latest ? failureOf(latest, now) : null
  const state = guestStayState({ ...booking, checkOutTime: property.checkOutTime }, now)
  const refusal = REFUSALS[state] ?? null
  const unpaid = booking.paymentStatus !== 'PAID'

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
    if (row && failed) otherFailures.push({ kind, reason: failed, at: row.updatedAt.toISOString() })
  }

  return {
    sent: lastSent
      ? { at: lastSent.sentAt!.toISOString(), trigger: lastSent.trigger === 'MANUAL' ? 'MANUAL' : 'AUTO' }
      : null,
    failure: latest && reason ? { at: latest.updatedAt.toISOString(), reason } : null,
    sending: latest?.status === 'PENDING' && !reason,
    scheduledFor: !lastSent && release.releaseAt ? release.releaseAt.toISOString() : null,
    hostSends: !refusal && !property.accessAutoSend,
    missing: refusal ? [] : missingAccessData(property),
    refusal,
    unpaid,
    otherFailures,
  }
}
