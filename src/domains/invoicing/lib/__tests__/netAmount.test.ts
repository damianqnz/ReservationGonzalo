import { includedVatCents, netCents } from '../netAmount'

describe('amount without VAT (S14)', () => {
  it('takes the included VAT out line by line, rounding each line', () => {
    expect(includedVatCents(27000, 6)).toBe(27000 - 25472)
    expect(netCents([27000, 3000], 6)).toBe(25472 + 2830)
    // Rounded per line: 9 + 9, where the sum of 20 would give 19
    expect(netCents([10, 10], 6)).toBe(18)
  })

  it('is the whole amount at 0% and ignores an absent line', () => {
    expect(netCents([27000, 0], 0)).toBe(27000)
  })

  it('is unknown while the VAT rate is', () => {
    expect(netCents([27000, 3000], null)).toBeNull()
  })
})
