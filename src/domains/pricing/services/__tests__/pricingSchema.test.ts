import { createPricingEntrySchema, updatePricingEntrySchema, calculatePriceQuerySchema } from '../../validations/pricingSchema'
import { createCouponSchema } from '../../validations/couponSchema'

const season = { kind: 'seasonal', name: 'Summer', startDate: '2027-07-01', endDate: '2027-07-31', pricePerNight: 120 }
const rule = (type: string, value: unknown, isPercentage = true) => ({ kind: 'rule', type, value, isPercentage })
const ok = (input: unknown) => createPricingEntrySchema.safeParse(input).success

describe('pricing entry input', () => {
  it.each([-1, NaN, Infinity, 1e9, '10'])('rejects rule value %p', (value) => {
    expect(ok(rule('WEEKEND_MARKUP', value, false))).toBe(false)
  })

  it.each([0, -5, NaN, Infinity, 1e9, '10'])('rejects seasonal price %p', (pricePerNight) => {
    expect(ok({ ...season, pricePerNight })).toBe(false)
  })

  it('caps a percentage long-stay discount at 100, not a weekend markup or a fixed amount', () => {
    expect(ok(rule('LONG_STAY_DISCOUNT', 101))).toBe(false)
    expect(ok(rule('LONG_STAY_DISCOUNT', 100))).toBe(true)
    expect(ok(rule('LONG_STAY_DISCOUNT', 101, false))).toBe(true)
    expect(ok(rule('WEEKEND_MARKUP', 150))).toBe(true)
  })

  it.each(['2027-02-30', '01/07/2027', '2027', '+275760-01-01'])('rejects date %p', (startDate) => {
    expect(ok({ ...season, startDate })).toBe(false)
    expect(calculatePriceQuerySchema.safeParse({ propertyId: 'p', checkIn: startDate, checkOut: '2027-08-01' }).success).toBe(false)
  })

  it('accepts a plain season and drops unknown fields', () => {
    const parsed = createPricingEntrySchema.parse({ ...season, propertyId: 'other', id: 'x' })
    expect(parsed).toEqual(season)
  })

  it('rejects an inverted date pair on update', () => {
    const update = (startDate: string, endDate: string) =>
      updatePricingEntrySchema.safeParse({ kind: 'seasonal', startDate, endDate }).success
    expect(update('2027-07-10', '2027-07-01')).toBe(false)
    expect(update('2027-07-01', '2027-07-10')).toBe(true)
  })

  it('lets an update move a season to a room or back to the whole property', () => {
    expect(updatePricingEntrySchema.parse({ kind: 'seasonal', roomId: null })).toEqual({ kind: 'seasonal', roomId: null })
    expect(updatePricingEntrySchema.parse({ kind: 'seasonal', roomId: 'r1' })).toEqual({ kind: 'seasonal', roomId: 'r1' })
  })
})

describe('coupon input', () => {
  it.each(['PERCENTAGE', 'FIRST_BOOKING'])('rejects a %s discount over 100', (type) => {
    expect(createCouponSchema.safeParse({ code: 'ABC', type, discountValue: 101 }).success).toBe(false)
    expect(createCouponSchema.safeParse({ code: 'ABC', type, discountValue: 100 }).success).toBe(true)
  })

  it('keeps fixed amounts over 100', () => {
    expect(createCouponSchema.safeParse({ code: 'ABC', type: 'FIXED_AMOUNT', discountValue: 500 }).success).toBe(true)
  })
})
