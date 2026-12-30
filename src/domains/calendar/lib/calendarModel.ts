import type { CalendarBlockedDate, CalendarBooking } from '@/domains/calendar/types'
import { formatBlockReason, parseSyncReason, SYNC_PREFIX } from './blockReasons'
import { addDays, diffDays, formatDay } from './calendarDays'

type Translate = (key: string) => string

const isActive = (booking: CalendarBooking) => booking.status !== 'CANCELLED'

/** Where a block comes from: the calendars that report it and/or the host. */
export function blockOrigin(reason: string | null, t: Translate): string {
  const manual = (value: string | null) =>
    value ? `${t('manual')}: ${formatBlockReason(value, t)}` : t('manual')
  if (!reason?.startsWith(SYNC_PREFIX)) return manual(reason)
  const { owners, host } = parseSyncReason(reason)
  return [owners.join(' + '), ...(host === null ? [] : [manual(host)])].join(' · ')
}

/** Consecutive nights of one block; `end` is the first free day. */
export interface BlockRun extends CalendarBlockedDate {
  start: string
  end: string
}

export function blockRuns(blocked: CalendarBlockedDate[]): BlockRun[] {
  const identity = (b: CalendarBlockedDate) => JSON.stringify([b.type, b.propertyId, b.roomId, b.reason])
  const sorted = [...blocked].sort((a, b) => identity(a).localeCompare(identity(b)) || a.date.localeCompare(b.date))
  const runs: BlockRun[] = []
  for (const block of sorted) {
    const last = runs.at(-1)
    if (last && identity(last) === identity(block) && last.end === block.date) last.end = addDays(block.date, 1)
    else runs.push({ ...block, start: block.date, end: addDays(block.date, 1) })
  }
  return runs.sort((a, b) => a.start.localeCompare(b.start) || (a.roomName ?? '').localeCompare(b.roomName ?? ''))
}

export interface StayItem {
  key: string
  kind: 'confirmed' | 'pending' | 'blocked'
  start: string
  end: string
  label: string
}

export function stayItems(bookings: CalendarBooking[], blocked: CalendarBlockedDate[], t: Translate): StayItem[] {
  return [
    ...bookings.filter(isActive).map((b): StayItem => ({
      key: b.id,
      kind: b.status === 'PENDING' ? 'pending' : 'confirmed',
      start: b.checkIn,
      end: b.checkOut,
      label: b.roomName ? `${b.guestName} · ${b.roomName}` : b.guestName,
    })),
    ...blockRuns(blocked).map((run): StayItem => ({
      key: `${run.type}-${run.id}`,
      kind: 'blocked',
      start: run.start,
      end: run.end,
      label: run.roomName ? `${run.roomName} · ${blockOrigin(run.reason, t)}` : blockOrigin(run.reason, t),
    })),
  ]
}

/**
 * A stay inside one week, on 14 half-day columns (grid lines 1-15): it starts in the
 * middle of the arrival day and ends in the middle of the departure day.
 */
export interface Segment extends StayItem {
  colStart: number
  colEnd: number
  lane: number
  continuesBefore: boolean
  continuesAfter: boolean
}

export function weekSegments(items: StayItem[], weekStart: string): Segment[] {
  const laneEnds: number[] = []
  return items
    .map((item) => ({
      item,
      from: 2 * diffDays(weekStart, item.start) + 2,
      to: 2 * diffDays(weekStart, item.end) + 2,
    }))
    .filter(({ from, to }) => from < 15 && to > 1)
    .sort((a, b) => a.from - b.from || b.to - a.to)
    .map(({ item, from, to }) => {
      const colStart = Math.max(1, from)
      const colEnd = Math.min(15, to)
      const free = laneEnds.findIndex((end) => end <= colStart)
      const lane = free === -1 ? laneEnds.length : free
      laneEnds[lane] = colEnd
      return { ...item, colStart, colEnd, lane, continuesBefore: from < 1, continuesAfter: to > 15 }
    })
}

/** How many stays touching a day (0-6) do not fit in the visible lanes. */
export function hiddenOn(segments: Segment[], day: number, lanes: number): number {
  return segments.filter((s) => s.lane >= lanes && s.colStart < 2 * day + 3 && s.colEnd > 2 * day + 1).length
}

export function dayAgenda(
  day: string,
  bookings: CalendarBooking[],
  blocked: CalendarBlockedDate[],
  roomSelected = false,
) {
  const active = bookings.filter(isActive)
  const arrivals = active.filter((b) => b.checkIn === day)
  const staying = active.filter((b) => b.checkIn < day && b.checkOut > day)
  const blocks = blocked.filter((b) => b.date === day)
  return {
    arrivals,
    departures: active.filter((b) => b.checkOut === day),
    staying,
    blocks,
    // One room's block does not close the all-rooms view
    free: !arrivals.length && !staying.length && !blocks.some((b) => roomSelected || b.type === 'property'),
    nextArrival: active.filter((b) => b.checkIn > day).sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0],
  }
}

/** A day in words, for screen readers. */
export function describeDay(
  day: string,
  bookings: CalendarBooking[],
  blocked: CalendarBlockedDate[],
  roomSelected: boolean,
  t: (key: string, values?: Record<string, string>) => string,
  locale: string,
): string {
  const { arrivals, departures, staying, blocks, free } = dayAgenda(day, bookings, blocked, roomSelected)
  return [
    formatDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
    ...arrivals.map((b) => t('day.arrival', { name: b.guestName })),
    ...departures.map((b) => t('day.departure', { name: b.guestName })),
    ...staying.map((b) => t('day.staying', { name: b.guestName })),
    ...blocks.map((b) =>
      t('day.blocked', { name: [b.roomName, blockOrigin(b.reason, t)].filter(Boolean).join(' · ') })),
    ...(free ? [t('day.free')] : []),
  ].join(', ')
}

/** What a block of `from`..`to` (last night included) would overlap. */
export function findConflicts(
  range: { from: string; to: string; propertyId: string; roomId: string },
  bookings: CalendarBooking[],
  blocked: CalendarBlockedDate[],
) {
  const inScope = (item: { propertyId: string; roomId: string | null }) =>
    item.propertyId === range.propertyId && (!range.roomId || !item.roomId || item.roomId === range.roomId)
  const nights = blocked.filter((b) => inScope(b) && b.date >= range.from && b.date <= range.to).map((b) => b.date)
  return {
    bookings: bookings.filter((b) => isActive(b) && inScope(b) && b.checkIn <= range.to && b.checkOut > range.from),
    blockedDays: [...new Set(nights)].sort(),
  }
}

/** Month step of a touch gesture; 0 unless it is clearly horizontal. */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return 0
  return dx < 0 ? 1 : -1
}
