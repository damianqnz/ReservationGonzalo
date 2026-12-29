import { generatePropertyICalFeed } from '../icalService'
import { resetTables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/domains/calendar/lib/safeFetch', () => ({
  ...jest.requireActual('@/domains/calendar/lib/safeFetch'),
  safeFetchText: jest.fn(),
}))

const day = (s: string) => new Date(`${s}T00:00:00.000Z`)

const property = { id: 'p1', title: 'Casa M&O', status: 'ACTIVE', hasRooms: true, maxGuests: 10, minNights: 1, maxNights: 30 }
const rooms = [
  { id: 'r-whole', propertyId: 'p1', type: 'ENTIRE_PLACE', status: 'ACTIVE', maxGuests: 10 },
  { id: 'r1', propertyId: 'p1', type: 'DOUBLE', status: 'ACTIVE', maxGuests: 2 },
  { id: 'r2', propertyId: 'p1', type: 'TWIN', status: 'ACTIVE', maxGuests: 2 },
]

const bookings = [
  { id: 'b-room', propertyId: 'p1', roomId: 'r1', status: 'CONFIRMED', checkIn: day('2026-03-10'), checkOut: day('2026-03-12') },
  { id: 'b-whole', propertyId: 'p1', roomId: 'r-whole', status: 'PENDING', checkIn: day('2026-03-20'), checkOut: day('2026-03-22') },
  { id: 'b-other', propertyId: 'p1', roomId: 'r2', status: 'CONFIRMED', checkIn: day('2026-04-01'), checkOut: day('2026-04-03') },
  { id: 'b-prop', propertyId: 'p1', roomId: null, status: 'CONFIRMED', checkIn: day('2026-06-01'), checkOut: day('2026-06-03') },
]

const blockedDates = [
  { id: 'bd1', propertyId: 'p1', date: day('2026-05-05'), reason: null },
  { id: 'bd2', propertyId: 'p1', date: day('2026-04-12'), reason: 'Sync: Airbnb' },
]

const roomBlockedDates = [
  { id: 'rbd1', roomId: 'r1', date: day('2026-04-10'), reason: 'Sync: Airbnb' },
  { id: 'rbd1-dup', roomId: 'r1', date: day('2026-04-10'), reason: null },
  { id: 'rbd2', roomId: 'r2', date: day('2026-04-11'), reason: null },
  { id: 'rbd3', roomId: 'r-whole', date: day('2026-04-12'), reason: null },
]

beforeEach(() => {
  resetTables({
    property: [property],
    room: rooms,
    booking: bookings,
    blockedDate: blockedDates,
    roomBlockedDate: roomBlockedDates,
  })
})

function eventDates(ics: string, kind: 'Reserved' | 'Blocked') {
  const events = ics.split('BEGIN:VEVENT').slice(1)
  return events
    .filter((e) => e.includes(`SUMMARY:${kind}`))
    .map((e) => /DTSTART;VALUE=DATE:(\d{8})/.exec(e)?.[1])
}

function bookingUids(ics: string) {
  return [...ics.matchAll(/UID:booking-([^@]+)@/g)].map((m) => m[1]).sort()
}

describe('iCal export uses the S2 availability rule', () => {
  it('room feed for a regular room includes its own, whole-house and property-level events, excludes sibling room events', async () => {
    const ics = await generatePropertyICalFeed('p1', 'r1')

    expect(bookingUids(ics)).toEqual(['b-prop', 'b-room', 'b-whole'])
    expect(eventDates(ics, 'Blocked')).toEqual(['20260410', '20260412', '20260505'])
  })

  it('room feed for the ENTIRE_PLACE room includes every room booking/block plus property events', async () => {
    const ics = await generatePropertyICalFeed('p1', 'r-whole')

    expect(bookingUids(ics)).toEqual(['b-other', 'b-prop', 'b-room', 'b-whole'])
    expect(eventDates(ics, 'Blocked')).toEqual(['20260410', '20260411', '20260412', '20260505'])
  })

  it('property feed includes room and whole-house bookings as well as property and room blocks', async () => {
    const ics = await generatePropertyICalFeed('p1', null)

    expect(bookingUids(ics)).toEqual(['b-other', 'b-prop', 'b-room', 'b-whole'])
    expect(eventDates(ics, 'Blocked')).toEqual(['20260410', '20260411', '20260412', '20260505'])
  })

  it('dedupes duplicate block rows into a single Blocked event per date', async () => {
    const ics = await generatePropertyICalFeed('p1', 'r1')
    expect([...ics.matchAll(/UID:blocked-20260412@/g)]).toHaveLength(1)
    expect([...ics.matchAll(/UID:blocked-20260410@/g)]).toHaveLength(1)
  })

  it('exports booking check-in/check-out half-open dates exactly and keeps the feed PII-free', async () => {
    const ics = await generatePropertyICalFeed('p1', 'r1')
    expect(ics).toMatch(/UID:booking-b-room@[\s\S]*?DTSTART;VALUE=DATE:20260310\r?\nDTEND;VALUE=DATE:20260312/)
    expect(ics).not.toMatch(/Ana|Silva|RG-/)
  })
})
