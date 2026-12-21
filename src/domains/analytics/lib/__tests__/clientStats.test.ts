import { computeClientStats } from '../clientStats'

const c = (country: string | null, marketing: boolean, spent: number) => ({
  guestCountry: country,
  acceptedMarketing: marketing,
  totalSpent: spent,
})

describe('computeClientStats (S24)', () => {
  it('aggregates the whole set', () => {
    expect(computeClientStats([c('PT', true, 100), c('PT', false, 300), c('ES', true, 200)])).toEqual({
      total: 3,
      marketing: 2,
      topCountry: 'PT',
      avgSpent: 200,
    })
  })

  it('is empty-safe', () => {
    expect(computeClientStats([])).toEqual({ total: 0, marketing: 0, topCountry: null, avgSpent: 0 })
  })

  it('ignores clients without a country when picking the top country', () => {
    expect(computeClientStats([c(null, false, 10), c(null, false, 10), c('FR', false, 10)]).topCountry).toBe('FR')
  })
})
