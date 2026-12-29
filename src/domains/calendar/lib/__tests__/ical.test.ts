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

  it('emits one event per booking and blocked date', () => {
    expect(feed.match(/BEGIN:VEVENT/g)).toHaveLength(3)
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

const feed = (...events: string[][]) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']),
    'END:VCALENDAR',
    '',
  ].join('\r\n')

const nights = (content: string) =>
  expandEventsToDates(parseICalFeed(content).events, NOW).map((d) => d.toISOString().slice(0, 10))

describe('parseICalFeed with platform feeds', () => {
  it('unfolds lines and ignores STATUS:CANCELLED events', () => {
    const content = feed(
      ['UID:a', 'DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260312', 'SUMMARY:Airbnb (Not av\r\n ailable)'],
      ['UID:b', 'DTSTART;VALUE=DATE:20260320', 'DTEND;VALUE=DATE:20260322', 'STATUS:CANCELLED'],
    )
    expect(parseICalFeed(content).events.map((e) => e.summary)).toEqual(['Airbnb (Not available)'])
    expect(nights(content)).toEqual(['2026-03-10', '2026-03-11'])
  })

  it.each([
    ['summer UTC times keep the checkout day free', '20260701T140000Z', '20260703T100000Z', ['2026-07-01', '2026-07-02']],
    ['a UTC instant at Lisbon midnight in summer is the next day', '20260630T230000Z', '20260702T230000Z', ['2026-07-01', '2026-07-02']],
    ['a winter UTC instant keeps its day', '20260110T230000Z', '20260112T230000Z', ['2026-01-10', '2026-01-11']],
    ['a same-day timed event blocks that day', '20260701T090000Z', '20260701T120000Z', ['2026-07-01']],
  ])('%s', (_name, start, end, expected) => {
    expect(nights(feed([`DTSTART:${start}`, `DTEND:${end}`]))).toEqual(expected)
  })

  it('reads TZID local datetimes as Lisbon wall dates across the DST change', () => {
    const content = feed([
      'DTSTART;TZID=Europe/Lisbon:20260328T150000',
      'DTEND;TZID=Europe/Lisbon:20260330T110000',
    ])
    expect(nights(content)).toEqual(['2026-03-28', '2026-03-29'])
  })

  it('blocks one night when DTEND is missing', () => {
    expect(nights(feed(['DTSTART;VALUE=DATE:20260310']))).toEqual(['2026-03-10'])
  })

  it('does not import the events this app exported', () => {
    const own = generateICalFeed(
      [{ id: 'bk_1', checkIn: day('2026-03-01'), checkOut: day('2026-03-05'), status: 'CONFIRMED' }],
      [{ date: day('2026-04-01') }],
      'Casa',
    )
    expect(parseICalFeed(own)).toEqual({ events: [], unreadable: 0 })
  })

  it('accepts a valid calendar with no events, with or without a BOM', () => {
    expect(parseICalFeed(feed())).toEqual({ events: [], unreadable: 0 })
    expect(parseICalFeed(`﻿${feed()}`).events).toEqual([])
  })

  const event = ['DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260312']
  it.each([
    ['an empty body', ''],
    ['an HTML page', '<!DOCTYPE html><html><body>Please log in</body></html>'],
    ['a feed cut off mid-event', feed(event, event).slice(0, -40)],
    ['a feed cut off between events', feed(event).replace('END:VCALENDAR', '')],
    ['an unclosed event', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20260310\r\nEND:VCALENDAR'],
  ])('rejects %s instead of reading it as "nothing booked"', (_name, content) => {
    expect(() => parseICalFeed(content)).toThrow('valid iCalendar')
  })

  it.each([
    ['an event without DTSTART', ['UID:x']],
    ['an unreadable DTSTART', ['DTSTART:tomorrow']],
  ])('counts %s and still reads the other events', (_name, bad) => {
    const result = parseICalFeed(feed(bad, event))
    expect(result.unreadable).toBe(1)
    expect(result.events).toHaveLength(1)
  })
})

describe('parseICalFeed event length', () => {
  const read = (...lines: string[]) => {
    const content = feed(lines)
    return { unreadable: parseICalFeed(content).unreadable, nights: nights(content) }
  }
  const nothing = { unreadable: 1, nights: [] }
  const startNightOnly = { unreadable: 1, nights: ['2026-03-10'] }
  const blocks = (...days: string[]) => ({ unreadable: 0, nights: days })

  it.each([
    ['an all-day DTEND equal to DTSTART', 'DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260310'],
    ['an all-day DTEND before DTSTART', 'DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260309'],
    ['a timed DTEND equal to DTSTART', 'DTSTART:20260310T100000Z', 'DTEND:20260310T100000Z'],
    ['a timed DTEND before DTSTART on the same day', 'DTSTART:20260310T100000', 'DTEND:20260310T090000'],
    ['an empty DTEND', 'DTSTART;VALUE=DATE:20260310', 'DTEND:'],
    ['an invalid DTEND', 'DTSTART;VALUE=DATE:20260310', 'DTEND:soon'],
  ])('blocks only the start night of %s and counts it', (_name, start, end) => {
    expect(read(start, end)).toEqual(startNightOnly)
  })

  it.each([
    ['P3D', ['2026-03-10', '2026-03-11', '2026-03-12']],
    ['P1W', ['2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14', '2026-03-15', '2026-03-16']],
    ['PT72H', ['2026-03-10', '2026-03-11', '2026-03-12']],
    ['P1DT12H', ['2026-03-10', '2026-03-11']],
  ])('reads DURATION %s of an all-day event', (duration, days) => {
    expect(read('DTSTART;VALUE=DATE:20260310', `DURATION:${duration}`)).toEqual(blocks(...days))
  })

  it('reads DURATION of a timed event up to its check-out day', () => {
    expect(read('DTSTART:20260310T150000Z', 'DURATION:P2DT20H')).toEqual(blocks('2026-03-10', '2026-03-11', '2026-03-12'))
    expect(read('DTSTART:20260310T090000', 'DURATION:PT2H')).toEqual(blocks('2026-03-10'))
  })

  it.each(['', 'soon', 'P', 'PT', 'P1DT', 'P0D', '-P3D', 'P1W2D', 'P3H', 'P99999999999W'])(
    'blocks only the start night for the DURATION "%s" and counts it',
    (duration) => {
      expect(read('DTSTART;VALUE=DATE:20260310', `DURATION:${duration}`)).toEqual(startNightOnly)
    },
  )

  const impossible = [
    '20261301',
    '20260340',
    '20270230',
    '20270699',
    '20270001',
    '20270300',
    '20260310T250000Z',
    '20260310T240000',
    '20260310T106100',
    '20260310T100061Z',
    '20270230T100000Z',
    '20270230T100000',
  ]

  it.each(impossible)('blocks nothing for the impossible DTSTART %s and counts it', (value) => {
    expect(read(`DTSTART:${value}`, 'DTEND;VALUE=DATE:20270705')).toEqual(nothing)
    expect(read(`DTSTART;TZID=Europe/Lisbon:${value}`, 'DURATION:P2D')).toEqual(nothing)
  })

  it.each(impossible)('never rolls the impossible DTEND %s over to another date', (value) => {
    expect(read('DTSTART;VALUE=DATE:20260310', `DTEND:${value}`)).toEqual(startNightOnly)
    expect(read('DTSTART;VALUE=DATE:20260310', `DTEND;TZID=Europe/Lisbon:${value}`)).toEqual(startNightOnly)
  })

  it('accepts a leap second without moving to the next day', () => {
    expect(read('DTSTART:20260310T235960', 'DURATION:PT1S')).toEqual(blocks('2026-03-10'))
    expect(read('DTSTART:20260310T100000Z', 'DTEND:20260311T235960Z')).toEqual(blocks('2026-03-10'))
  })

  it.each([
    ['cancelled', 'STATUS:CANCELLED'],
    ['own export', 'UID:booking-1@reservationgonzalo.pt'],
  ])('still skips a %s event with an unusable end', (_name, line) => {
    expect(read('DTSTART;VALUE=DATE:20260310', 'DTEND:soon', line)).toEqual(blocks())
  })

  it('prefers DTEND, and ignores what an alarm inside the event says', () => {
    expect(read('DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260311', 'DURATION:P5D')).toEqual(blocks('2026-03-10'))
    expect(
      read('DTSTART;VALUE=DATE:20260310', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'DURATION:PT15M', 'END:VALARM', 'DURATION:P2D'),
    ).toEqual(blocks('2026-03-10', '2026-03-11'))
    expect(
      read('DTSTART;VALUE=DATE:20260310', 'DURATION:P2D', 'BEGIN:VALARM', 'DURATION:PT15M', 'END:VALARM'),
    ).toEqual(blocks('2026-03-10', '2026-03-11'))
  })
})
