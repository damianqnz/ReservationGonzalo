import { quoteStay } from '../pricingService'
import { createReservation } from '@/domains/booking/services/reservationService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUniqueOrThrow: jest.fn(), findUnique: jest.fn() },
    room: { findUniqueOrThrow: jest.fn() },
    $transaction: jest.fn(),
  },
}))
jest.mock('@/domains/booking/services/availabilityService', () => ({
  ACTIVE_BOOKING_STATUSES: ['PENDING', 'CONFIRMED'],
  evaluateBookingOption: jest.fn().mockResolvedValue({ available: true, unit: null }),
}))

const mockDb = db as unknown as {
  property: { findUniqueOrThrow: jest.Mock; findUnique: jest.Mock }
  room: { findUniqueOrThrow: jest.Mock }
  $transaction: jest.Mock
}

const fees = { cleaningFee: 35, securityDeposit: 150, currency: 'EUR' }

beforeEach(() => {
  mockDb.property.findUniqueOrThrow.mockResolvedValue({
    ...fees,
    pricePerNight: 100,
    seasonalPrices: [],
    pricingRules: [{ type: 'WEEKEND_MARKUP', value: 20, isPercentage: true }],
  })
  mockDb.property.findUnique.mockResolvedValue(fees)
  mockDb.room.findUniqueOrThrow.mockResolvedValue({
    pricePerNight: 60,
    seasonalPrices: [
      { startDate: new Date('2027-01-08'), endDate: new Date('2027-01-08'), pricePerNight: 90 },
    ],
    pricingRules: [],
  })
})

// Thu 7 → Sun 10 Jan 2027: Friday (seasonal 90 + 20%) and Saturday (60 + 20%).
const checkIn = new Date('2027-01-07')
const checkOut = new Date('2027-01-10')

describe('quoteStay (S4)', () => {
  it('adds cleaning fee and deposit to the seasonal and weekend accommodation price', async () => {
    await expect(quoteStay('p1', 'r1', checkIn, checkOut)).resolves.toEqual({
      nights: 3,
      pricePerNight: 80,
      cleaningFee: 35,
      securityDeposit: 150,
      total: 425,
      currency: 'EUR',
    })
  })

  it('equals the total the server stores for the same booking', async () => {
    let charged: number | undefined
    mockDb.$transaction.mockImplementation(async (run: (tx: unknown) => unknown) =>
      run({
        $executeRaw: jest.fn(),
        booking: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn(async ({ data }: { data: { totalPrice: number } }) => {
            charged = data.totalPrice
            return { id: 'b1' }
          }),
        },
        searchEvent: { updateMany: jest.fn() },
      }),
    )
    const quote = await quoteStay('p1', 'r1', checkIn, checkOut)
    await createReservation({
      propertyId: 'p1',
      roomId: 'r1',
      checkIn,
      checkOut,
      guestName: 'Ana',
      guestEmail: 'ana@example.com',
      guestCount: 2,
    }).catch(() => undefined)

    expect(charged).toBe(quote.total)
  })
})
