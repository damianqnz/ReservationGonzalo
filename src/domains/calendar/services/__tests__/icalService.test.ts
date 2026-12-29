import { generatePropertyICalFeed, syncExternalCalendar } from '../icalService'
import { db } from '@/shared/lib/db'
import { SafeFetchError, safeFetchText } from '@/domains/calendar/lib/safeFetch'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    room: { findMany: jest.fn(), findUnique: jest.fn() },
    booking: { findMany: jest.fn() },
    blockedDate: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    roomBlockedDate: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    iCalSync: { update: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}))

jest.mock('@/domains/calendar/lib/safeFetch', () => ({
  ...jest.requireActual('@/domains/calendar/lib/safeFetch'),
  safeFetchText: jest.fn(),
}))

const mockDb = db as unknown as {
  property: { findUnique: jest.Mock }
  room: { findMany: jest.Mock; findUnique: jest.Mock }
  booking: { findMany: jest.Mock }
  blockedDate: { findMany: jest.Mock; deleteMany: jest.Mock; createMany: jest.Mock }
  roomBlockedDate: { findMany: jest.Mock; deleteMany: jest.Mock; createMany: jest.Mock }
  iCalSync: { update: jest.Mock }
  $transaction: jest.Mock
}
const mockFetch = safeFetchText as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  mockDb.room.findMany.mockResolvedValue([])
  mockDb.blockedDate.findMany.mockResolvedValue([])
  mockDb.roomBlockedDate.findMany.mockResolvedValue([])
  mockDb.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(mockDb))
})

describe('generatePropertyICalFeed', () => {
  it('exports bookings without guest names or confirmation codes', async () => {
    mockDb.property.findUnique.mockResolvedValue({ title: 'Casa Alfama' })
    mockDb.booking.findMany.mockResolvedValue([
      {
        id: 'bk_1',
        roomId: null,
        confirmationCode: 'RG-ABC123',
        guestName: 'Maria Silva',
        checkIn: new Date('2026-03-01T00:00:00Z'),
        checkOut: new Date('2026-03-05T00:00:00Z'),
        status: 'CONFIRMED',
      },
    ])
    mockDb.blockedDate.findMany.mockResolvedValue([{ date: new Date('2026-04-01T00:00:00Z'), reason: 'Sync: Airbnb' }])

    const ics = await generatePropertyICalFeed('prop-1', null)

    expect(ics).toContain('SUMMARY:Reserved')
    expect(ics).toContain('SUMMARY:Blocked')
    expect(ics).not.toMatch(/Maria|Silva|RG-ABC123|Airbnb/)
  })

  it('does not even select guest data from the database', async () => {
    mockDb.property.findUnique.mockResolvedValue({ title: 'Casa' })
    mockDb.booking.findMany.mockResolvedValue([])
    mockDb.roomBlockedDate.findMany.mockResolvedValue([])

    await generatePropertyICalFeed('prop-1', 'room-1')

    const select = mockDb.booking.findMany.mock.calls[0][0].select
    expect(select).not.toHaveProperty('guestName')
    expect(select).not.toHaveProperty('confirmationCode')
  })
})

describe('syncExternalCalendar', () => {
  const ics = (events: Array<[string, string]>) =>
    [
      'BEGIN:VCALENDAR',
      ...events.flatMap(([s, e], i) => [
        'BEGIN:VEVENT',
        `UID:e${i}`,
        `DTSTART;VALUE=DATE:${s}`,
        `DTEND;VALUE=DATE:${e}`,
        'END:VEVENT',
      ]),
      'END:VCALENDAR',
    ].join('\r\n')

  it('does not touch the database when the URL is rejected by the safe fetcher', async () => {
    mockFetch.mockRejectedValue(new SafeFetchError('Host resolves to a private address.'))

    await expect(
      syncExternalCalendar('prop-1', null, 'https://127.0.0.1/a.ics', 'Evil', 'sync-1'),
    ).rejects.toThrow(SafeFetchError)

    expect(mockDb.$transaction).not.toHaveBeenCalled()
    expect(mockDb.blockedDate.deleteMany).not.toHaveBeenCalled()
    expect(mockDb.blockedDate.createMany).not.toHaveBeenCalled()
    expect(mockDb.iCalSync.update).not.toHaveBeenCalled()
  })

  it('fails on a non-2xx response without touching existing blocks', async () => {
    mockFetch.mockResolvedValue({ status: 500, body: '' })
    await expect(syncExternalCalendar('prop-1', null, 'https://a.test/a.ics', 'X', 's')).rejects.toThrow(/HTTP 500/)
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })

  it('blocks each night of a normal event', async () => {
    // Use dates relative to today so the 2-year horizon never makes this flaky
    const start = new Date()
    start.setUTCDate(start.getUTCDate() + 10)
    const end = new Date(start)
    end.setUTCDate(end.getUTCDate() + 3)
    const fmt = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '')
    mockFetch.mockResolvedValue({ status: 200, body: ics([[fmt(start), fmt(end)]]) })

    const result = await syncExternalCalendar('prop-1', null, 'https://a.test/a.ics', 'Airbnb', 'sync-1')

    expect(result).toEqual({ syncedDates: 3, source: 'Airbnb', unreadable: 0 })
    expect(mockDb.blockedDate.createMany).toHaveBeenCalledTimes(1)
    expect(mockDb.blockedDate.createMany.mock.calls[0][0].data).toHaveLength(3)
    expect(mockDb.iCalSync.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'sync-1' }, data: expect.objectContaining({ syncedDates: 3 }) }),
    )
  })

  it('blocks current/future nights of an ancient event and clips events ending beyond 2 years to the horizon', async () => {
    const today = new Date()
    const plus = (days: number) => {
      const d = new Date(today)
      d.setUTCDate(d.getUTCDate() + days)
      return d.toISOString().slice(0, 10).replace(/-/g, '')
    }
    mockFetch.mockResolvedValue({
      status: 200,
      body: ics([
        [plus(-3000), plus(300)], // started long ago, ends in 300 days → clipped to today
        [plus(400), plus(900)], // starts in 400 days, ends > 2 years ahead → clipped to the horizon, not skipped
      ]),
    })

    const result = await syncExternalCalendar('prop-1', null, 'https://a.test/a.ics', 'X', 'sync-1')

    expect(result.syncedDates).toBe(300 + 330)
    expect(mockDb.blockedDate.createMany.mock.calls[0][0].data).toHaveLength(300 + 330)
  })

  it('writes room blocks for a room sync', async () => {
    const d = new Date()
    d.setUTCDate(d.getUTCDate() + 5)
    const e = new Date(d)
    e.setUTCDate(e.getUTCDate() + 1)
    const fmt = (x: Date) => x.toISOString().slice(0, 10).replace(/-/g, '')
    mockFetch.mockResolvedValue({ status: 200, body: ics([[fmt(d), fmt(e)]]) })

    await syncExternalCalendar('prop-1', 'room-1', 'https://a.test/a.ics', 'Booking', 'sync-2')

    expect(mockDb.roomBlockedDate.createMany).toHaveBeenCalledTimes(1)
    expect(mockDb.blockedDate.createMany).not.toHaveBeenCalled()
  })
})
