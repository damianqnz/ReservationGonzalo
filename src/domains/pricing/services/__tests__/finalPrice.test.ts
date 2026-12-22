import { getFinalPrice, toStripeAmount, isBelowStripeMinimum } from '../finalPrice'

describe('getFinalPrice (S4 — one final price = total − discount)', () => {
  it('subtracts the discount from the total', () => {
    expect(getFinalPrice({ totalPrice: 100, discountAmount: 20 })).toBe(80)
  })

  it('returns the total when there is no discount (null, undefined or 0)', () => {
    expect(getFinalPrice({ totalPrice: 100, discountAmount: null })).toBe(100)
    expect(getFinalPrice({ totalPrice: 100 })).toBe(100)
    expect(getFinalPrice({ totalPrice: 100, discountAmount: 0 })).toBe(100)
  })

  it('never goes below zero', () => {
    expect(getFinalPrice({ totalPrice: 50, discountAmount: 80 })).toBe(0)
  })

  it('rounds to cents so floating point noise never reaches Stripe', () => {
    expect(getFinalPrice({ totalPrice: 100.1, discountAmount: 0.2 })).toBe(99.9)
  })
})

describe('isBelowStripeMinimum (L14 R3-001 — the €0.50 minimum compared in integer cents)', () => {
  it('is true for a price above zero but under 50 cents', () => {
    expect(isBelowStripeMinimum(0.49)).toBe(true)
    expect(isBelowStripeMinimum(0.01)).toBe(true)
  })

  it('is false for zero (free booking) and for exactly the minimum', () => {
    expect(isBelowStripeMinimum(0)).toBe(false)
    expect(isBelowStripeMinimum(0.5)).toBe(false)
    expect(isBelowStripeMinimum(80)).toBe(false)
  })

  it('compares the rounded cent amount, never the float', () => {
    // 0.4999 is 49.99 cents: it charges as exactly 50 cents, which Stripe accepts
    expect(isBelowStripeMinimum(0.4999)).toBe(false)
    // 0.494 rounds down to 49 cents: not chargeable
    expect(isBelowStripeMinimum(0.494)).toBe(true)
  })
})

describe('toStripeAmount', () => {
  it('converts euros to integer cents', () => {
    expect(toStripeAmount(80)).toBe(8000)
    expect(toStripeAmount(99.9)).toBe(9990)
    expect(toStripeAmount(0.29)).toBe(29)
  })
})
