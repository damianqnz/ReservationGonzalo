import { getInvoiceAmounts } from '@/domains/invoicing/lib/invoiceAmounts'
import { getFinalPrice, toStripeAmount } from '@/domains/pricing/services/finalPrice'

const stored = (over: Partial<Parameters<typeof getInvoiceAmounts>[0]> = {}) => ({
  totalPrice: 450,
  cleaningFee: 50,
  securityDeposit: 100,
  discountAmount: 0,
  ...over,
})

describe('getInvoiceAmounts', () => {
  it('splits accommodation and cleaning fee and excludes the deposit', () => {
    expect(getInvoiceAmounts(stored())).toEqual({
      invoiceable: true,
      accommodationCents: 30000,
      cleaningFeeCents: 5000,
      totalCents: 35000,
      lines: [
        { kind: 'ACCOMMODATION', amountCents: 30000 },
        { kind: 'CLEANING_FEE', amountCents: 5000 },
      ],
    })
  })

  it('takes the discount off the accommodation only', () => {
    expect(getInvoiceAmounts(stored({ discountAmount: 30 }))).toMatchObject({
      accommodationCents: 27000,
      cleaningFeeCents: 5000,
      totalCents: 32000,
    })
  })

  it.each([null, undefined])('treats a %s discount as zero', (discountAmount) => {
    expect(getInvoiceAmounts(stored({ discountAmount }))).toMatchObject({ totalCents: 35000 })
  })

  it('rounds float amounts to whole cents', () => {
    const result = getInvoiceAmounts(
      stored({ totalPrice: 0.1 + 0.2, cleaningFee: 0.2, securityDeposit: 0 }),
    )
    expect(result).toMatchObject({ accommodationCents: 10, cleaningFeeCents: 20, totalCents: 30 })
  })

  it('omits a zero line when the discount covers all the nights', () => {
    expect(getInvoiceAmounts(stored({ discountAmount: 300 }))).toEqual({
      invoiceable: true,
      accommodationCents: 0,
      cleaningFeeCents: 5000,
      totalCents: 5000,
      lines: [{ kind: 'CLEANING_FEE', amountCents: 5000 }],
    })
  })

  it('omits the cleaning line when there is no fee', () => {
    expect(getInvoiceAmounts(stored({ totalPrice: 400, cleaningFee: 0 }))).toMatchObject({
      lines: [{ kind: 'ACCOMMODATION', amountCents: 30000 }],
    })
  })

  it('never produces a negative line when the discount exceeds the nights', () => {
    expect(getInvoiceAmounts(stored({ discountAmount: 320 }))).toMatchObject({
      accommodationCents: 0,
      cleaningFeeCents: 3000,
      totalCents: 3000,
    })
  })

  it.each([
    ['full discount with no fee', stored({ totalPrice: 400, cleaningFee: 0, discountAmount: 300 })],
    ['only a deposit', stored({ totalPrice: 100, cleaningFee: 0 })],
    ['discount above the whole price', stored({ discountAmount: 1000 })],
  ])('reports a %s as not invoiceable', (_name, booking) => {
    expect(getInvoiceAmounts(booking)).toEqual({ invoiceable: false })
  })

  it('always adds up to the final price minus the deposit, in cents', () => {
    const bookings = [
      stored({ totalPrice: 1234.57, cleaningFee: 33.33, securityDeposit: 0.1, discountAmount: 0.2 }),
      stored({ totalPrice: 99.99, cleaningFee: 19.995, securityDeposit: 0, discountAmount: 7.005 }),
    ]
    for (const booking of bookings) {
      const result = getInvoiceAmounts(booking)
      if (!result.invoiceable) throw new Error('expected an invoiceable booking')
      const expected = toStripeAmount(getFinalPrice(booking)) - toStripeAmount(booking.securityDeposit)
      expect(result.totalCents).toBe(expected)
      expect(result.lines.reduce((sum, line) => sum + line.amountCents, 0)).toBe(expected)
    }
  })
})
