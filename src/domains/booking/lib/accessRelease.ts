import { TIME_ZONE } from '@/i18n/config'

export const DEFAULT_CHECK_IN_TIME = '15:00'
export const DEFAULT_CHECK_OUT_TIME = '11:00'

export interface StayBooking {
  status: string
  paymentStatus: string
  checkOut: Date
  checkOutTime: string
}

export interface AccessReleaseInput extends StayBooking {
  checkIn: Date
  checkInTime: string
  /** properties.accessAutoSend */
  autoSend: boolean
  /** properties.accessSendHoursBefore */
  hoursBefore: number
  /** The access details were already sent successfully, automatically or by the host */
  sent: boolean
}

export type AccessRelease =
  | { released: true; releaseAt: Date | null; endsAt: Date }
  | { released: false; reason: 'SCHEDULED'; releaseAt: Date }
  | { released: false; reason: 'HOST_SENDS' | 'NOT_ELIGIBLE' | 'STAY_OVER'; releaseAt: null }

const wallClock = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
})

function offsetAt(instant: number): number {
  const parts = Object.fromEntries(wallClock.formatToParts(instant).map((p) => [p.type, Number(p.value)]))
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
  return wall - Math.floor(instant / 60_000) * 60_000
}

const lisbonDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today's calendar day in Lisbon, `offset` days away, as stay dates are stored (UTC midnight). */
export function stayDay(now: Date, offset = 0): Date {
  return new Date(new Date(`${lisbonDate.format(now)}T00:00:00Z`).getTime() + offset * 24 * 60 * 60 * 1000)
}

/**
 * Automatic access emails and missing-data alerts start only until the end of the check-in day;
 * later only one already started goes on, so a stay under way is never emailed out of the blue.
 */
export function autoAccessMayStart(checkIn: Date, now: Date): boolean {
  return stayDay(now) <= checkIn
}

/** The instant of `time` on the property's clock, on the calendar day stored as UTC midnight. */
export function stayInstant(day: Date, time: string, fallback: string): Date {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim()) ?? /^(\d\d):(\d\d)$/.exec(fallback)!
  const asUtc = Date.UTC(
    day.getUTCFullYear(),
    day.getUTCMonth(),
    day.getUTCDate(),
    Number(match[1]),
    Number(match[2]),
  )
  // Second pass: the offset at the guess can differ from the offset at the answer around DST
  const guess = asUtc - offsetAt(asUtc)
  return new Date(asUtc - offsetAt(guess))
}

const stayEnd = (booking: StayBooking) =>
  stayInstant(booking.checkOut, booking.checkOutTime, DEFAULT_CHECK_OUT_TIME)

/**
 * The single rule for "are the access details released for this booking, and when will they be".
 * The guest page and the sending jobs must both use it.
 */
export function accessRelease(input: AccessReleaseInput, now = new Date()): AccessRelease {
  // Unpaid bookings get the details only when the host sent them by hand
  const paid = input.paymentStatus === 'PAID' || (input.sent && input.paymentStatus !== 'REFUNDED')
  if (input.status !== 'CONFIRMED' || !paid) {
    return { released: false, reason: 'NOT_ELIGIBLE', releaseAt: null }
  }
  const endsAt = stayEnd(input)
  if (now >= endsAt) return { released: false, reason: 'STAY_OVER', releaseAt: null }

  const releaseAt = input.autoSend
    ? new Date(
        stayInstant(input.checkIn, input.checkInTime, DEFAULT_CHECK_IN_TIME).getTime() -
          input.hoursBefore * 60 * 60 * 1000,
      )
    : null
  if (input.sent || (releaseAt && now >= releaseAt)) return { released: true, releaseAt, endsAt }
  if (releaseAt) return { released: false, reason: 'SCHEDULED', releaseAt }
  return { released: false, reason: 'HOST_SENDS', releaseAt: null }
}

export type GuestStayState = 'confirmed' | 'pending' | 'cancelled' | 'refunded' | 'past' | 'noShow'

/** What the guest should be told first about their booking. */
export function guestStayState(booking: StayBooking, now = new Date()): GuestStayState {
  if (booking.paymentStatus === 'REFUNDED') return 'refunded'
  if (booking.status === 'CANCELLED') return 'cancelled'
  if (booking.status === 'NO_SHOW') return 'noShow'
  if (booking.status === 'COMPLETED' || now >= stayEnd(booking)) return 'past'
  return booking.status === 'CONFIRMED' ? 'confirmed' : 'pending'
}
