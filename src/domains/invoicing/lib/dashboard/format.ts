export const formatMoney = (cents: number | null, currency: string, locale: string): string =>
  cents === null ? '—' : new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100)

const DATE = { day: 'numeric', month: 'short', year: 'numeric' } as const

/** A stored stay day (YYYY-MM-DD) range. */
export const formatStay = (checkIn: string, checkOut: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { ...DATE, timeZone: 'UTC' }).formatRange(new Date(checkIn), new Date(checkOut))

/** Invoices are dated in Lisbon. */
export const formatDate = (iso: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { ...DATE, timeZone: 'Europe/Lisbon' }).format(new Date(iso))

export const formatDateTime = (iso: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { ...DATE, hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Lisbon' }).format(
    new Date(iso),
  )
