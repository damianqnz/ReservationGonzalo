import { generateICalFeed, expandEventsToDates, parseICalFeed } from '../ical'

const NOW = new Date('2026-01-01T00:00:00.000Z')
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

describe('generateICalFeed (public .ics privacy)', () => {
  // Even if a caller hands over a full booking row, PII must not reach the feed
  const bookingRow = {
    id: 'bk_1',
    confirmationCode: 'RG-ABC123',
    guestName: 'Maria Silva',
    checkIn: day('2026-03-01'),
    checkOut: day('2026-03-05'),
    status: 'CONFIRMED',
  }
  const blockedRows = [
    { date: day('2026-04-01'), reason: 'Sync: Airbnb' },
    { date: day('2026-04-02'), reason: 'Owner: João visits' },
  ]
  const feed = generateICalFeed(
    [bookingRow],
    blockedRows,
    'Casa Alfama',
  )

  it('does not include guest names or confirmation codes anywhere', () => {
    expect(feed).not.toContain('Maria')
    expect(feed).not.toContain('Silva')
    expect(feed).not.toContain('RG-ABC123')
  })

  it('does not leak blocked-date reasons', () => {
    expect(feed).not.toContain('Sync: Airbnb')
    expect(feed).not.toContain('João')
  })

  it('labels bookings "Reserved" and blocked dates "Blocked"', () => {
    const summaries = feed.split('\r\n').filter((l) => l.startsWith('SUMMARY:'))
    expect(summaries).toEqual(['SUMMARY:Reserved', 'SUMMARY:Blocked', 'SUMMARY:Blocked'])
  })

  it('keeps a stable UID per booking that is not the confirmation code', () => {
    expect(feed).toContain('UID:booking-bk_1@reservationgonzalo.pt')
  })

  it('still produces the dates and status of the booking', () => {
    expect(feed).toContain('DTSTART;VALUE=DATE:20260301')
    expect(feed).toContain('DTEND;VALUE=DATE:20260305')
    expect(feed).toContain('STATUS:CONFIRMED')
  })

  it('round-trips through parseICalFeed', () => {
    expect(parseICalFeed(feed)).toHaveLength(3)
  })
})

describe('expandEventsToDates', () => {
  const ev = (start: string, end: string) => ({ uid: 'u', summary: '', startDate: day(start), endDate: day(end) })

  it('expands each night of a normal event', () => {
    const dates = expandEventsToDates([ev('2026-03-01', '2026-03-04')], NOW)
    expect(dates.map((d) => d.toISOString().slice(0, 10))).toEqual(['2026-03-01', '2026-03-02', '2026-03-03'])
  })

  it('never blocks nights before today (UTC) and never exceeds 730 nights', () => {
    // started in 2025, ends at the 2-year horizon: only 2026-01-01 onwards is kept
    const dates = expandEventsToDates([ev('2025-01-01', '2028-01-01')], NOW)
    expect(dates).toHaveLength(730)
    expect(dates[0].toISOString().slice(0, 10)).toBe('2026-01-01')
  })

  it('clips an ancient start to today instead of expanding from the ancient date', () => {
    const t0 = Date.now()
    const dates = expandEventsToDates([ev('1900-01-01', '2026-01-11')], NOW)
    expect(dates).toHaveLength(10)
    expect(dates[0].toISOString().slice(0, 10)).toBe('2026-01-01')
    expect(dates.every((d) => d >= NOW)).toBe(true)
    expect(Date.now() - t0).toBeLessThan(1000)
  })

  it('ignores events that already ended', () => {
    expect(expandEventsToDates([ev('2020-01-01', '2025-12-31')], NOW)).toEqual([])
    expect(expandEventsToDates([ev('2025-12-30', '2026-01-01')], NOW)).toEqual([])
  })

  it('includes today when "now" is mid-day', () => {
    const midday = new Date('2026-01-01T15:30:00.000Z')
    const dates = expandEventsToDates([ev('2025-12-30', '2026-01-03')], midday)
    expect(dates.map((d) => d.toISOString().slice(0, 10))).toEqual(['2026-01-01', '2026-01-02'])
  })

  it('clips events that end more than 2 years ahead to the horizon (R1-004)', () => {
    // NOW = 2026-01-01 → horizon = 2028-01-01 (now + 730 days)
    const dates = expandEventsToDates([ev('2026-06-01', '2028-06-01')], NOW)
    expect(dates).toHaveLength(579)
    expect(dates[0].toISOString().slice(0, 10)).toBe('2026-06-01')
    expect(dates[dates.length - 1].toISOString().slice(0, 10)).toBe('2027-12-31')

    // a hostile far-future end is clipped the same way, not skipped
    expect(expandEventsToDates([ev('2026-06-01', '9999-12-31')], NOW)).toHaveLength(579)
  })

  it('keeps events that end within 2 years ahead', () => {
    expect(expandEventsToDates([ev('2027-12-20', '2027-12-25')], NOW)).toHaveLength(5)
  })

  it('de-duplicates overlapping events', () => {
    const dates = expandEventsToDates([ev('2026-03-01', '2026-03-04'), ev('2026-03-03', '2026-03-06')], NOW)
    expect(dates).toHaveLength(5)
  })
})
