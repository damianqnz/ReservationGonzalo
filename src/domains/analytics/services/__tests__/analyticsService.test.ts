import { computeAnalytics } from '../analyticsService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findMany: jest.fn() },
    roomBlockedDate: { findMany: jest.fn() },
    property: { findMany: jest.fn() },
    searchEvent: { findMany: jest.fn() },
  },
}))

const mockDb = db as unknown as {
  booking: { findMany: jest.Mock }
  roomBlockedDate: { findMany: jest.Mock }
  property: { findMany: jest.Mock }
  searchEvent: { findMany: jest.Mock }
}

function booking(totalPrice: number, discountAmount: number | null) {
  return {
    checkIn: new Date('2026-05-10T12:00:00Z'),
    nights: 2,
    totalPrice,
    discountAmount,
    status: 'CONFIRMED',
    source: 'WEBSITE',
    guestCountry: 'PT',
    propertyId: 'p1',
    createdAt: new Date('2026-04-01T12:00:00Z'),
    room: null,
    property: { title: 'Casa A' },
  }
}

beforeEach(() => {
  jest.resetAllMocks()
  mockDb.roomBlockedDate.findMany.mockResolvedValue([])
  mockDb.property.findMany.mockResolvedValue([{ id: 'p1', title: 'Casa A', _count: { rooms: 0 } }])
  mockDb.searchEvent.findMany.mockResolvedValue([])
})

describe('computeAnalytics revenue (T4b)', () => {
  it('sums the discounted final price, not the list price', async () => {
    mockDb.booking.findMany.mockResolvedValue([booking(200, 50), booking(100, null)])

    const data = await computeAnalytics('o1', 2026)

    expect(data.yearTotals.revenue).toBe(250)
    expect(data.bookingsByMonth[4].revenue).toBe(250)
    expect(data.bookingsByYear.find((y) => y.year === 2026)?.revenue).toBe(250)
    expect(data.byProperty[0].revenue).toBe(250)
    expect(data.avgBookingValue).toBe(125)
    expect(data.netAdrByChannel[0].grossRevenue).toBe(250)
  })

  it('asks the database for discountAmount', async () => {
    mockDb.booking.findMany.mockResolvedValue([])
    await computeAnalytics('o1', 2026)
    expect(mockDb.booking.findMany.mock.calls[0][0].select.discountAmount).toBe(true)
  })
})
