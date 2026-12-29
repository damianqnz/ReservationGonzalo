import { calculateTotalPrice } from '../pricingService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUniqueOrThrow: jest.fn() },
    room: { findUniqueOrThrow: jest.fn() },
  },
}))

const mockDb = db as unknown as {
  property: { findUniqueOrThrow: jest.Mock }
  room: { findUniqueOrThrow: jest.Mock }
}

type Rule = { type: string; value: number; isPercentage: boolean }
type Season = { startDate: Date; endDate: Date; pricePerNight: number }

function property(pricePerNight: number, pricingRules: Rule[] = [], seasonalPrices: Season[] = []) {
  mockDb.property.findUniqueOrThrow.mockResolvedValue({ pricePerNight, pricingRules, seasonalPrices })
}

const min = (value: number): Rule => ({ type: 'MINIMUM_PRICE', value, isPercentage: false })
const weekend = (value: number, isPercentage: boolean): Rule => ({ type: 'WEEKEND_MARKUP', value, isPercentage })
const longStay = (value: number, isPercentage: boolean): Rule => ({ type: 'LONG_STAY_DISCOUNT', value, isPercentage })

const stay = (from: string, to: string, roomId: string | null = null) =>
  calculateTotalPrice('p1', roomId, new Date(from), new Date(to))

// 2027-01-04 is a Monday, 2027-01-07 a Thursday.
describe('minimum price per night', () => {
  it('raises every night below the floor', async () => {
    property(40, [min(50)])
    await expect(stay('2027-01-04', '2027-01-07')).resolves.toMatchObject({ baseSubtotal: 150, subtotal: 150, totalPrice: 150 })
  })

  it('applies after the weekend markup and keeps the lines adding up', async () => {
    // Thu 40→50, Fri 45→50, Sat 45→50
    property(40, [weekend(5, false), min(50)])
    await expect(stay('2027-01-07', '2027-01-10')).resolves.toMatchObject({
      baseSubtotal: 140, weekendMarkup: 10, subtotal: 150, totalPrice: 150,
    })
  })

  it('raises only the cheap seasonal night', async () => {
    property(100, [min(50)], [{ startDate: new Date('2027-01-04'), endDate: new Date('2027-01-04'), pricePerNight: 30 }])
    await expect(stay('2027-01-04', '2027-01-06')).resolves.toMatchObject({ totalPrice: 150 })
  })
})

describe('long-stay discount', () => {
  it.each([
    ['2027-01-10', 6, 600],
    ['2027-01-11', 7, 630],
  ])('starts at 7 nights (%s)', async (to, nights, total) => {
    property(100, [longStay(10, true)])
    await expect(stay('2027-01-04', to)).resolves.toMatchObject({ nights, totalPrice: total })
  })
})

describe('cents', () => {
  it('rounds the weekend markup', async () => {
    // Fri 99.99 + 10% (9.999)
    property(99.99, [weekend(10, true)])
    await expect(stay('2027-01-08', '2027-01-09')).resolves.toMatchObject({ weekendMarkup: 10, totalPrice: 109.99 })
  })

  it('rounds the long-stay discount', async () => {
    // 7 × 33.33 = 233.31; 15% = 34.9965
    property(33.33, [longStay(15, true)])
    await expect(stay('2027-01-04', '2027-01-11')).resolves.toMatchObject({
      subtotal: 233.31, longStayDiscount: 35, totalPrice: 198.31,
    })
  })
})

describe('date range', () => {
  it.each([
    ['inverted', '2027-01-05', '2027-01-04', 'Check-out must be after check-in'],
    ['same day', '2027-01-05', '2027-01-05', 'Check-out must be after check-in'],
    ['invalid', 'nope', '2027-01-05', 'Check-out must be after check-in'],
    ['multi-year', '2027-01-05', '9999-12-31', 'Stay cannot be longer than 730 nights'],
  ])('rejects a %s range before reading prices', async (_name, from, to, message) => {
    mockDb.property.findUniqueOrThrow.mockClear()
    await expect(stay(from, to)).rejects.toThrow(message)
    expect(mockDb.property.findUniqueOrThrow).not.toHaveBeenCalled()
  })

  it('counts calendar nights across the spring DST change', async () => {
    property(100)
    await expect(stay('2027-03-27', '2027-03-29')).resolves.toMatchObject({ nights: 2, totalPrice: 200 })
  })
})

describe('rooms', () => {
  it('reads only a room of that property, and only rules and seasons filed under it', async () => {
    property(100)
    mockDb.room.findUniqueOrThrow.mockResolvedValue({ pricePerNight: 60, pricingRules: [], seasonalPrices: [] })
    await stay('2027-01-04', '2027-01-05', 'r1')
    const { where, select } = mockDb.room.findUniqueOrThrow.mock.calls.at(-1)[0]
    expect(where).toEqual({ id: 'r1', propertyId: 'p1' })
    expect(select.pricingRules.where).toEqual({ propertyId: 'p1' })
    expect(select.seasonalPrices.where).toEqual({ propertyId: 'p1' })
  })
})

describe('all rules combined', () => {
  it('applies season, weekend markup, floor, then long-stay discount', async () => {
    // Mon 4 → Mon 11: 100, 100, 30→80 (floor), 100, 110, 110, 100 = 700; −10% = 630
    property(
      100,
      [weekend(10, true), min(80), longStay(10, true)],
      [{ startDate: new Date('2027-01-06'), endDate: new Date('2027-01-06'), pricePerNight: 30 }],
    )
    await expect(stay('2027-01-04', '2027-01-11')).resolves.toMatchObject({
      baseSubtotal: 680, weekendMarkup: 20, subtotal: 700, longStayDiscount: 70, totalPrice: 630, pricePerNight: 90,
    })
  })
})
