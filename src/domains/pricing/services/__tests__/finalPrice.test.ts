import { getFinalPrice, toStripeAmount } from '../finalPrice'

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

describe('toStripeAmount', () => {
  it('converts euros to integer cents', () => {
    expect(toStripeAmount(80)).toBe(8000)
    expect(toStripeAmount(99.9)).toBe(9990)
    expect(toStripeAmount(0.29)).toBe(29)
  })
})
