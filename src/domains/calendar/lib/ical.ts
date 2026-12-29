// ─── iCal generation and parsing utilities ────────────────────────────────────

import { SafeFetchError } from '@/domains/calendar/lib/safeFetch'

const UID_DOMAIN = '@reservationgonzalo.pt'

/**
 * The public feed must not expose guest PII or confirmation codes (S25), so
 * the booking shape deliberately carries neither.
 */
export interface BookingForICal {
  id: string
  checkIn: Date
  checkOut: Date
  status: string
}

export interface BlockedDateForICal {
  date: Date
}

export interface ICalEvent {
  uid: string
  summary: string
  startDate: Date
  endDate: Date
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toICalDate(date: Date): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

function toICalDateTime(date: Date): string {
  const y = date.getUTCFullYear()
  const mo = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  const h = String(date.getUTCHours()).padStart(2, '0')
  const mi = String(date.getUTCMinutes()).padStart(2, '0')
  const s = String(date.getUTCSeconds()).padStart(2, '0')
  return `${y}${mo}${d}T${h}${mi}${s}Z`
}

function escapeText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
}

/**
 * Folds long lines at 75 octets per RFC 5545.
 * Continuation lines begin with a single space.
 */
function foldLine(line: string): string {
  const MAX = 75
  if (line.length <= MAX) return line

  const out: string[] = [line.substring(0, MAX)]
  let pos = MAX
  while (pos < line.length) {
    out.push(' ' + line.substring(pos, pos + MAX - 1))
    pos += MAX - 1
  }
  return out.join('\r\n')
}

// ─── generateICalFeed ─────────────────────────────────────────────────────────

/**
 * Generates a valid RFC 5545 iCalendar (.ics) string from bookings and
 * blocked dates. Suitable for Airbnb / Booking.com calendar sync.
 * Events are anonymous: "Reserved" / "Blocked" only.
 */
export function generateICalFeed(
  bookings: BookingForICal[],
  blockedDates: BlockedDateForICal[],
  propertyName: string,
): string {
  const dtstamp = toICalDateTime(new Date())
  const lines: string[] = []

  lines.push('BEGIN:VCALENDAR')
  lines.push('VERSION:2.0')
  lines.push('PRODID:-//ReservationGonzalo//PT')
  lines.push('CALSCALE:GREGORIAN')
  lines.push('METHOD:PUBLISH')
  lines.push(foldLine(`X-WR-CALNAME:${escapeText(propertyName)}`))
  lines.push('X-WR-TIMEZONE:Europe/Lisbon')

  // ── Booking events ──────────────────────────────────────────────────────
  for (const booking of bookings) {
    const status = booking.status === 'CONFIRMED' ? 'CONFIRMED' : 'TENTATIVE'

    lines.push('BEGIN:VEVENT')
    lines.push(foldLine(`UID:booking-${booking.id}${UID_DOMAIN}`))
    lines.push(`DTSTAMP:${dtstamp}`)
    lines.push(`DTSTART;VALUE=DATE:${toICalDate(booking.checkIn)}`)
    lines.push(`DTEND;VALUE=DATE:${toICalDate(booking.checkOut)}`)
    lines.push(foldLine(`SUMMARY:Reserved`))
    lines.push(`STATUS:${status}`)
    lines.push('END:VEVENT')
  }

  // ── Blocked date events ─────────────────────────────────────────────────
  for (const blocked of blockedDates) {
    const endDate = new Date(blocked.date)
    endDate.setUTCDate(endDate.getUTCDate() + 1)

    const uid = `blocked-${toICalDate(blocked.date)}${UID_DOMAIN}`

    lines.push('BEGIN:VEVENT')
    lines.push(foldLine(`UID:${uid}`))
    lines.push(`DTSTAMP:${dtstamp}`)
    lines.push(`DTSTART;VALUE=DATE:${toICalDate(blocked.date)}`)
    lines.push(`DTEND;VALUE=DATE:${toICalDate(endDate)}`)
    lines.push('SUMMARY:Blocked')
    lines.push('STATUS:CONFIRMED')
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')

  // RFC 5545 requires CRLF line endings
  return lines.join('\r\n') + '\r\n'
}

// ─── expandEventsToDates ──────────────────────────────────────────────────────

const DAY_MS = 86_400_000

/** Max nights expanded from a single imported event. */
export const MAX_EVENT_DAYS = 730
/** Events ending further ahead than this are clipped to it. */
export const MAX_HORIZON_DAYS = 730

/**
 * Expands parsed events into the unique list of blocked nights (UTC dates).
 * Only current/future nights are produced: the start is clipped to today (UTC).
 * Each event contributes at most MAX_EVENT_DAYS nights, and events ending more
 * than MAX_HORIZON_DAYS from `now` are clipped to that horizon, so a hostile or
 * broken feed cannot make the importer loop over millions of days (R1-004).
 */
export function expandEventsToDates(events: ICalEvent[], now: Date = new Date()): Date[] {
  // The horizon boundary is the midnight of the UTC date MAX_HORIZON_DAYS days
  // ahead, so the result does not depend on the time of day the sync runs at.
  const horizon = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + MAX_HORIZON_DAYS * DAY_MS
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const seen = new Set<number>()
  const dates: Date[] = []

  for (const event of events) {
    // Events ending beyond the horizon are clipped to it, not skipped (R1-004).
    const end = event.endDate.getTime() > horizon ? new Date(horizon) : event.endDate

    const eventStart = Date.UTC(
      event.startDate.getUTCFullYear(),
      event.startDate.getUTCMonth(),
      event.startDate.getUTCDate(),
    )
    const startDay = Math.max(eventStart, today)
    const totalDays = Math.ceil((end.getTime() - startDay) / DAY_MS)
    const days = Math.min(totalDays, MAX_EVENT_DAYS)

    for (let i = 0; i < days; i++) {
      const t = startDay + i * DAY_MS
      if (seen.has(t)) continue
      seen.add(t)
      dates.push(new Date(t))
    }
  }

  return dates
}

// ─── parseICalFeed ────────────────────────────────────────────────────────────

/** Not a complete, readable calendar: the caller must keep what is already blocked. */
function invalidFeed(): SafeFetchError {
  return new SafeFetchError('The URL did not return a complete, valid iCalendar feed.', 'remote')
}

/**
 * Parses iCalendar content from Airbnb, Booking.com, or Google Calendar.
 * Handles folded lines, VALUE=DATE, UTC datetime, and local datetime variants.
 * Cancelled events and events this app exported are left out. Throws when the
 * body is not a complete calendar; events with unreadable dates are counted in
 * `unreadable`, so the caller knows the list may be missing reservations. One
 * with a readable start but an unreadable end is still listed for its start night.
 */
export function parseICalFeed(icalContent: string): { events: ICalEvent[]; unreadable: number } {
  // 1. Unfold lines (RFC 5545: continuation lines start with SPACE or HT)
  const unfolded = icalContent
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')

  const events: ICalEvent[] = []
  let unreadable = 0
  const rawLines = unfolded.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)

  if (rawLines[0] !== 'BEGIN:VCALENDAR' || rawLines.at(-1) !== 'END:VCALENDAR') {
    throw invalidFeed()
  }

  let inEvent = false
  let uid = ''
  let summary = ''
  let status = ''
  let dtstart = ''
  let dtend: string | null = null
  let duration: string | null = null
  // Depth of components inside the event (VALARM has its own DURATION)
  let nested = 0

  for (const line of rawLines) {
    if (line === 'BEGIN:VEVENT') {
      if (inEvent) throw invalidFeed()
      inEvent = true
      uid = ''
      summary = ''
      status = ''
      dtstart = ''
      dtend = null
      duration = null
      nested = 0
      continue
    }

    if (line === 'END:VEVENT') {
      if (!inEvent) throw invalidFeed()
      inEvent = false
      if (status === 'CANCELLED' || uid.endsWith(UID_DOMAIN)) continue

      const start = parseICalTime(dtstart)
      const endDate = start && eventEndDay(start, dtend, duration)
      if (!endDate) unreadable++
      if (!start) continue

      events.push({ uid, summary, startDate: start.day, endDate: endDate ?? nextDay(start.day) })
      continue
    }

    if (!inEvent) continue

    if (line.startsWith('BEGIN:')) nested++
    else if (line.startsWith('END:')) nested--
    if (nested > 0) continue

    // Split property name from value (first colon separates them)
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) continue

    const propFull = line.substring(0, colonIdx)
    const value = line.substring(colonIdx + 1)

    // Property name is before the first semicolon (params follow)
    const propName = propFull.split(';')[0].toUpperCase()

    switch (propName) {
      case 'UID':
        uid = value.trim()
        break
      case 'SUMMARY':
        summary = value
          .replace(/\\n/g, '\n')
          .replace(/\\,/g, ',')
          .replace(/\\;/g, ';')
          .replace(/\\\\/g, '\\')
          .trim()
        break
      case 'STATUS':
        status = value.trim().toUpperCase()
        break
      case 'DTSTART':
        dtstart = value.trim()
        break
      case 'DTEND':
        dtend = value.trim()
        break
      case 'DURATION':
        duration = value.trim()
        break
    }
  }

  if (inEvent) throw invalidFeed()

  return { events, unreadable }
}

function nextDay(date: Date): Date {
  return new Date(date.getTime() + DAY_MS)
}

const LISBON_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

interface ICalTime {
  /** Calendar day in Lisbon, as midnight UTC */
  day: Date
  /** UTC instant, or the wall-clock time read as UTC for local values */
  at: number
  utc: boolean
  timed: boolean
}

function icalTime(at: number, utc: boolean, timed: boolean): ICalTime | null {
  const instant = new Date(at)
  if (Number.isNaN(instant.getTime())) return null
  const isoDay = utc ? LISBON_DAY.format(instant) : instant.toISOString().slice(0, 10)
  const day = new Date(`${isoDay}T00:00:00Z`)
  return Number.isNaN(day.getTime()) ? null : { day, at, utc, timed }
}

/**
 * Parses a DTSTART / DTEND value.
 * Handles: YYYYMMDD (date-only), YYYYMMDDTHHMMSSZ (UTC datetime → day in Lisbon),
 * and YYYYMMDDTHHMMSS (local or TZID datetime → its own wall date).
 */
function parseICalTime(value: string): ICalTime | null {
  // Strip timezone parameter suffix if present (e.g. value="20260101" from "DTSTART;TZID=...:20260101")
  const v = value.split(':').pop()?.trim() ?? value

  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i.exec(v)
  if (!match) return null
  const [, y, mo, d, h, mi, s, utc] = match

  // A leap second (:60) is read as :59 so it stays on its own day
  const wall = `${y}-${mo}-${d}T${h ?? '00'}:${mi ?? '00'}:${s === '60' ? '59' : (s ?? '00')}`
  const at = Date.parse(`${wall}Z`)
  // Date.parse rolls 30 February or 24:00 over to another date instead of failing
  if (!new Date(at).toJSON()?.startsWith(wall)) return null
  return icalTime(at, !!utc, h !== undefined)
}

/** A positive RFC 5545 DURATION in milliseconds, or null. */
function parseICalDuration(value: string): number | null {
  const match = /^\+?P(?:(\d+)W|(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i.exec(value)
  if (!match) return null
  const [w, d, h, m, s] = match.slice(1).map((n) => Number(n ?? 0))
  const ms = (((w * 7 + d) * 24 + h) * 60 + m) * 60_000 + s * 1000
  return ms > 0 ? ms : null
}

/**
 * The day after the last night of an event (exclusive), or null when its length cannot
 * be read. An end at or before the start is unreadable: importing it as empty would
 * free the nights it used to block. Without DTEND or DURATION it lasts one day.
 */
function eventEndDay(start: ICalTime, dtend: string | null, duration: string | null): Date | null {
  let end: ICalTime | null
  if (dtend !== null) {
    end = parseICalTime(dtend)
  } else if (duration !== null) {
    const ms = parseICalDuration(duration)
    if (ms === null) return null
    // An all-day event covers every day the duration reaches into
    const length = start.timed ? ms : Math.ceil(ms / DAY_MS) * DAY_MS
    end = icalTime(start.at + length, start.utc, start.timed)
  } else {
    return nextDay(start.day)
  }

  if (!end || end.at <= start.at) return null
  // A timed event that starts and ends on the same day still occupies it
  return end.day > start.day ? end.day : nextDay(start.day)
}
