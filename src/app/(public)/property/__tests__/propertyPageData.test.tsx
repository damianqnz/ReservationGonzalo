import type { ReactElement } from 'react'
import PropertyPage from '../[slug]/page'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn(), findUniqueOrThrow: jest.fn() },
    room: { findUniqueOrThrow: jest.fn() },
    review: { findMany: jest.fn() },
  },
}))
jest.mock('@/domains/booking/services/availabilityService', () => ({
  getOfferableUnits: jest.fn().mockResolvedValue([{ id: 'r1' }]),
  getUnavailableDates: jest.fn().mockResolvedValue([new Date('2027-03-10T00:00:00Z')]),
  getUnavailableDatesForRoom: jest.fn().mockResolvedValue([new Date('2027-03-11T00:00:00Z')]),
}))
jest.mock('@/domains/property/components/PropertyDetailsClient', () => ({
  __esModule: true,
  default: () => null,
}))
jest.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async () => Object.assign((key: string) => key, { raw: () => ({ 'Água quente': 'Hot water' }) }),
}))

const PRIVATE = {
  accessCode: 'SECRET-CODE', wifiName: 'SECRET-NET', wifiPassword: 'SECRET-PASS',
  accessInstructions: 'SECRET-HOW', contactPhone: 'SECRET-PHONE', floor: 'SECRET-FLOOR',
}

type Query = { select?: Record<string, unknown>; include?: Record<string, unknown> }

/** Applies a Prisma select/include to a record, so unselected columns stay behind. */
function project(record: unknown, query: unknown): unknown {
  if (Array.isArray(record)) return record.map((item) => project(item, query))
  if (!record || typeof record !== 'object' || record instanceof Date || !query || query === true) return record
  const { select, include } = query as Query
  const source = record as Record<string, unknown>
  if (include) {
    const nested = Object.fromEntries(Object.entries(include).map(([k, q]) => [k, project(source[k], q)]))
    return { ...source, ...nested }
  }
  if (!select) return record
  return Object.fromEntries(Object.entries(select).map(([k, q]) => [k, project(source[k], q)]))
}

const stored = {
  ...PRIVATE,
  id: 'p1', title: 'Casa </script>', slug: 'casa', description: 'Desc', city: 'Parede', country: 'Portugal',
  address: 'Rua', currency: 'EUR', pricePerNight: 100, cleaningFee: 35, securityDeposit: 150, hasRooms: true,
  services: '["Água quente","Custom"]', maxNights: 14, airbnbUrl: null, bookingUrl: null,
  latitude: null, longitude: null,
  images: [{ id: 'i1', url: '/world/a.webp', publicId: 'casa/a.webp', alt: null, order: 0, isCover: true, category: null }],
  amenities: [{ amenity: { name: 'WiFi', icon: null } }],
  rooms: [{ id: 'r1', name: 'Room', pricePerNight: 60, bedrooms: 1, services: '["Água quente"]', images: [] }],
  owner: { id: 'o1', name: 'Owner', image: null, createdAt: new Date('2020-01-01'), email: 'SECRET@example.com' },
  pricingRules: [],
  seasonalPrices: [],
}

const findProperty = db.property.findUnique as unknown as jest.Mock
const findReviews = db.review.findMany as unknown as jest.Mock

beforeEach(() => {
  findProperty.mockImplementation(async (query: Query) => project(stored, query))
  ;(db.property.findUniqueOrThrow as unknown as jest.Mock).mockImplementation(async (query: Query) =>
    project(stored, query),
  )
  ;(db.room.findUniqueOrThrow as unknown as jest.Mock).mockResolvedValue({
    pricePerNight: 60, seasonalPrices: [], pricingRules: [],
  })
  findReviews.mockResolvedValue([
    { id: 'v1', guestName: 'Ana Silva', rating: 5, comment: 'Good', ownerReply: null, source: 'WEBSITE', stayDate: null, booking: null },
    { id: 'v2', guestName: 'Bo Berg', rating: 4, comment: null, ownerReply: 'Thanks', source: 'AIRBNB', stayDate: null, booking: null },
  ])
})

async function renderPage(search: Record<string, string> = {}) {
  const tree = (await PropertyPage({
    params: Promise.resolve({ slug: 'casa' }),
    searchParams: Promise.resolve(search),
  })) as ReactElement<{ children: ReactElement<Record<string, unknown>>[] }>
  const [script, client] = tree.props.children
  const jsonLd = (script.props.dangerouslySetInnerHTML as { __html: string }).__html
  return { jsonLd, props: client.props as Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
}

describe('property page', () => {
  it('sends no private field to the client (S3)', async () => {
    const { props, jsonLd } = await renderPage({ checkIn: '2027-01-11', checkOut: '2027-01-13' })
    expect(JSON.stringify(props) + jsonLd).not.toContain('SECRET')
  })

  it('translates the services the dashboard stored', async () => {
    const { props } = await renderPage()
    expect(props.property.services).toEqual(['WiFi', 'Hot water', 'Custom'])
    expect(props.property.rooms[0].services).toEqual(['Hot water'])
  })

  it('quotes each offerable unit with the server price (S4)', async () => {
    const { props } = await renderPage({ checkIn: '2027-01-11', checkOut: '2027-01-13' })
    expect(props.quotes).toEqual({
      r1: { nights: 2, pricePerNight: 60, cleaningFee: 35, securityDeposit: 150, total: 305, currency: 'EUR' },
    })
    expect((await renderPage()).props.quotes).toEqual({})
  })

  it('uses published, non-rejected reviews with first names and a real average (S5)', async () => {
    const { props } = await renderPage()
    expect(findReviews).toHaveBeenCalledWith(
      expect.objectContaining({ where: { propertyId: 'p1', isPublished: true, isRejected: false }, take: undefined }),
    )
    expect(props.property.reviews.map((r: { guestName: string }) => r.guestName)).toEqual(['Ana', 'Bo'])
    expect(props.property.avgRating).toBe(4.5)
    expect(props.property.reviewCount).toBe(2)
  })

  it('emits an ISO country, working image URLs and an unbreakable script (S6, S7)', async () => {
    const { jsonLd } = await renderPage()
    expect(jsonLd).not.toContain('</script>')
    const data = JSON.parse(jsonLd)
    expect(data.address.addressCountry).toBe('PT')
    expect(data.image[0].url).toMatch(/^https?:\/\/[^/]+\/world\/a\.webp$/)
  })

  it('sends the guest picker the unavailable nights per unit, as dates only', async () => {
    const { props } = await renderPage()
    expect(props.unavailableDates).toEqual({ property: ['2027-03-10'], r1: ['2027-03-11'] })
  })
})

describe('property page — dates and stay limits (S9, S10)', () => {
  it.each([
    ['2027-02-30', '2027-03-05'],
    ['garbage', '2027-03-05'],
    ['2027-03-01', '2027-02-30'],
    ['2027-03-05', '2027-03-01'],
  ])('ignores the dates %s → %s', async (checkIn, checkOut) => {
    const { props } = await renderPage({ checkIn, checkOut })
    expect(props.checkIn).toBeUndefined()
    expect(props.checkOut).toBeUndefined()
    expect(props.nights).toBeUndefined()
    expect(props.quotes).toEqual({})
    expect(props.stayLimits).toEqual({})
  })

  it('tells the client the season minimum of a refused room instead of a quote', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    ;(db.room.findUniqueOrThrow as unknown as jest.Mock).mockResolvedValue({
      pricePerNight: 60,
      pricingRules: [],
      seasonalPrices: [
        { startDate: new Date('2027-01-01'), endDate: new Date('2027-01-31'), pricePerNight: 70, minNights: 5 },
      ],
    })
    const { props } = await renderPage({ checkIn: '2027-01-11', checkOut: '2027-01-13' })
    expect(props.quotes).toEqual({})
    expect(props.stayLimits).toEqual({ r1: { kind: 'min', nights: 5 } })
  })

  it.each([
    ['2027-01-13', { kind: 'min', nights: 3 }],
    ['2027-01-31', { kind: 'max', nights: 14 }],
  ])('names the property stay limit broken by a stay until %s', async (checkOut, limit) => {
    findProperty.mockImplementation(async (query: Query) => project({ ...stored, minNights: 3 }, query))
    const { props } = await renderPage({ checkIn: '2027-01-11', checkOut })
    expect(props.stayLimits).toEqual({ property: limit })
  })
})
