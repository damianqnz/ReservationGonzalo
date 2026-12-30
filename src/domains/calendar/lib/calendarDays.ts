/**
 * Calendar days are YYYY-MM-DD strings and all arithmetic is done in UTC, so no
 * server or browser time zone can move a day.
 */

const date = (day: string) => new Date(`${day}T00:00:00Z`)

export const toDay = (value: Date) => value.toISOString().slice(0, 10)

export function addDays(day: string, count: number): string {
  const next = date(day)
  next.setUTCDate(next.getUTCDate() + count)
  return toDay(next)
}

export function diffDays(from: string, to: string): number {
  return Math.round((date(to).getTime() - date(from).getTime()) / 86_400_000)
}

export function addMonths(month: string, count: number): string {
  const next = date(`${month}-01`)
  next.setUTCMonth(next.getUTCMonth() + count)
  return toDay(next).slice(0, 7)
}

/** The Monday-first weeks that hold a day of the month (four to six). */
export function monthGrid(month: string): string[] {
  const first = `${month}-01`
  const lead = (date(first).getUTCDay() + 6) % 7
  const length = 7 * Math.ceil((lead + diffDays(first, `${addMonths(month, 1)}-01`)) / 7)
  return Array.from({ length }, (_, i) => addDays(first, i - lead))
}

export function parseMonth(value: string | undefined, fallback: string): string {
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : fallback
}

export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function formatDay(day: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date(day))
}
