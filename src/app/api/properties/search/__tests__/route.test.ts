import { NextRequest } from 'next/server'
import { GET } from '../route'
import { searchProperties } from '@/domains/property/services/propertyService'

jest.mock('@/domains/property/services/propertyService', () => ({
  searchProperties: jest.fn(),
}))

const mockSearch = searchProperties as jest.Mock

const get = (query: string) =>
  GET(new NextRequest(`http://localhost/api/properties/search?${query}`))

beforeEach(() => {
  jest.clearAllMocks()
  mockSearch.mockResolvedValue({ data: { properties: [] }, error: null })
})

describe('GET /api/properties/search — adults and children (S5)', () => {
  const range = 'checkIn=2030-03-10&checkOut=2030-03-12'

  it('forwards adults and children as the total guest count plus the children count', async () => {
    const res = await get(`${range}&adults=2&children=1`)
    expect(res.status).toBe(200)
    expect(mockSearch).toHaveBeenCalledWith(
      expect.objectContaining({ guests: 3, children: 1 }),
    )
  })

  it('keeps legacy guests searches working (all adults)', async () => {
    const res = await get(`${range}&guests=3`)
    expect(res.status).toBe(200)
    expect(mockSearch).toHaveBeenCalledWith(
      expect.objectContaining({ guests: 3, children: 0 }),
    )
  })

  it('rejects an out-of-range guests value with 400 and searches nothing', async () => {
    expect((await get(`${range}&guests=51`)).status).toBe(400)
    expect(mockSearch).not.toHaveBeenCalled()
  })

  it('rejects children without adults and a mismatching total with 400', async () => {
    expect((await get(`${range}&children=1`)).status).toBe(400)
    expect((await get(`${range}&guests=4&adults=2&children=1`)).status).toBe(400)
    expect(mockSearch).not.toHaveBeenCalled()
  })
})

describe('GET /api/properties/search — impossible dates (S10)', () => {
  it.each([
    'checkIn=2027-02-30&checkOut=2027-03-05',
    'checkIn=garbage&checkOut=2027-03-05',
    'checkIn=2027-03-05&checkOut=2027-03-01',
  ])('answers 400 to %s and searches nothing', async (query) => {
    expect((await get(query)).status).toBe(400)
    expect(mockSearch).not.toHaveBeenCalled()
  })
})

describe('GET /api/properties/search — stay limit (S10)', () => {
  // 730 nights after 2030-03-10 is 2032-03-09
  it('answers 400 to a stay one night over the booking limit and searches nothing', async () => {
    const res = await get('checkIn=2030-03-10&checkOut=2032-03-10')

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ data: null })
    expect(mockSearch).not.toHaveBeenCalled()
  })

  it('searches a stay of exactly the booking limit', async () => {
    expect((await get('checkIn=2030-03-10&checkOut=2032-03-09')).status).toBe(200)
    expect(mockSearch).toHaveBeenCalledTimes(1)
  })
})
