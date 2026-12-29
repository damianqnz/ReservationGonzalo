import { calculateTotalPrice, PricingRangeError } from '../pricingService'
import { validateCoupon } from '../couponService'
import { getNightsTotal, isBelowStripeMinimum } from '../finalPrice'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUniqueOrThrow: jest.fn() },
    room: { findUniqueOrThrow: jest.fn() },
    booking: { findUnique: jest.fn(), findFirst: jest.fn() },
    coupon: { findFirst: jest.fn() },
  },
}))

const mockDb = db as unknown as {
  property: { findUniqueOrThrow: jest.Mock }
  booking: { findUnique: jest.Mock; findFirst: jest.Mock }
  coupon: { findFirst: jest.Mock }
}

function property(pricingRules: unknown[] = [], seasonalPrices: unknown[] = []) {
  mockDb.property.findUniqueOrThrow.mockResolvedValue({ pricePerNight: 100, pricingRules, seasonalPrices })
}

const quote = (from: string, to: string) => calculateTotalPrice('p1', null, new Date(from), new Date(to))

const longStay = (value: number) => ({ type: 'LONG_STAY_DISCOUNT', value, isPercentage: false })

describe('fixed long-stay discount (S8)', () => {
  // Mon 4 → Mon 11 Jan 2027: 7 nights of 100
  it('is taken once from the nights total', async () => {
    property([longStay(50)])
    await expect(quote('2027-01-04', '2027-01-11')).resolves.toMatchObject({ longStayDiscount: 50, totalPrice: 650 })
  })

  it('never takes the nights total below zero', async () => {
    property([longStay(900)])
    await expect(quote('2027-01-04', '2027-01-11')).resolves.toMatchObject({ longStayDiscount: 700, totalPrice: 0 })
  })

  it('still stops at the minimum price per night', async () => {
    property([longStay(900), { type: 'MINIMUM_PRICE', value: 40, isPercentage: false }])
    await expect(quote('2027-01-04', '2027-01-11')).resolves.toMatchObject({ longStayDiscount: 420, totalPrice: 280 })
  })
})

describe('season minimum nights (S9)', () => {
  const season = {
    startDate: new Date('2027-02-10'),
    endDate: new Date('2027-02-20'),
    pricePerNight: 200,
    minNights: 3,
  }

  it.each([
    ['first day of the season', '2027-02-10', '2027-02-12'],
    ['last day of the season', '2027-02-20', '2027-02-22'],
  ])('rejects a short stay arriving on the %s', async (_name, from, to) => {
    property([], [season])
    const rejection = quote(from, to)
    await expect(rejection).rejects.toBeInstanceOf(PricingRangeError)
    await expect(rejection).rejects.toMatchObject({
      status: 400,
      minNights: 3,
      message: 'Minimum stay for these dates is 3 nights',
    })
  })

  it('accepts a stay of exactly the minimum', async () => {
    property([], [season])
    await expect(quote('2027-02-10', '2027-02-13')).resolves.toMatchObject({ totalPrice: 600 })
  })

  it.each([
    ['before it and running into it', '2027-02-09', '2027-02-11', 300],
    ['the day after it ends', '2027-02-21', '2027-02-22', 100],
  ])('does not apply to a stay arriving %s', async (_name, from, to, total) => {
    property([], [season])
    await expect(quote(from, to)).resolves.toMatchObject({ totalPrice: total })
  })
})

describe('coupons discount only the nights (S7)', () => {
  // 2 nights of 100 + 35 cleaning + 150 deposit
  const stored = { totalPrice: 385, cleaningFee: 35, securityDeposit: 150 }

  async function validate(type: string, discountValue: number, booking = stored) {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, nights: 2, status: 'PENDING', couponUsage: null })
    mockDb.coupon.findFirst.mockResolvedValue({
      id: 'c1', type, discountValue, isActive: true, expiresAt: null, maxUses: null,
      currentUses: 0, minNights: null, minOrderAmount: null, description: null,
    })
    return validateCoupon('X', 'b1', 'a@b.pt')
  }

  it('separates the nights from the fees of a stored booking', () => {
    expect(getNightsTotal(stored)).toBe(200)
    expect(getNightsTotal({ totalPrice: 0.3, cleaningFee: 0.1, securityDeposit: 0.2 })).toBe(0)
  })

  it.each([
    ['100% coupon', 'PERCENTAGE', 100, 200, 185],
    ['10% coupon', 'PERCENTAGE', 10, 20, 365],
    ['first booking', 'FIRST_BOOKING', 100, 200, 185],
    ['fixed amount over the nights total', 'FIXED_AMOUNT', 500, 200, 185],
    ['multiple use fixed over the nights total', 'MULTIPLE_USE', 300, 200, 185],
    ['multiple use percentage', 'MULTIPLE_USE', 50, 100, 285],
  ])('%s', async (_name, type, value, discount, finalPrice) => {
    mockDb.booking.findFirst.mockResolvedValue(null)
    await expect(validate(type, value)).resolves.toMatchObject({ valid: true, discount, finalPrice })
  })

  it('may take the nights below the minimum price per night', async () => {
    // minimum 80/night: the stored nights are already 160, the coupon still applies in full
    await expect(validate('PERCENTAGE', 90, { totalPrice: 345, cleaningFee: 35, securityDeposit: 150 }))
      .resolves.toMatchObject({ discount: 144, finalPrice: 201 })
  })

  it('rejects a coupon that leaves only a fee under the Stripe minimum', async () => {
    await expect(validate('PERCENTAGE', 100, { totalPrice: 200.3, cleaningFee: 0.3, securityDeposit: 0 }))
      .resolves.toMatchObject({ valid: false, code: 'BELOW_MINIMUM' })
  })

  it.each([
    [0, false],
    [0.01, true],
    [0.49, true],
    [0.5, false],
  ])('Stripe minimum for €%s', (price, below) => {
    expect(isBelowStripeMinimum(price)).toBe(below)
  })
})
