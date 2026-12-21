import { netRevenue } from '../revenue'

describe('netRevenue (T4b)', () => {
  it('is the booked total minus the discount', () => {
    expect(netRevenue({ totalPrice: 300, discountAmount: 50 })).toBe(250)
  })

  it('treats null sums as zero', () => {
    expect(netRevenue({ totalPrice: null, discountAmount: null })).toBe(0)
    expect(netRevenue({ totalPrice: 120, discountAmount: null })).toBe(120)
  })

  it('never goes below zero', () => {
    expect(netRevenue({ totalPrice: 10, discountAmount: 30 })).toBe(0)
  })
})
