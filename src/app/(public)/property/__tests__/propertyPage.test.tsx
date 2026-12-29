import { renderToStaticMarkup } from 'react-dom/server'
import PropertyPage from '../[slug]/page'
import { db } from '@/shared/lib/db'
import { getOfferableUnits } from '@/domains/booking/services/availabilityService'

const findUnique = db.property.findUnique as unknown as jest.Mock
jest.mock('@/shared/lib/db', () => ({
  db: { property: { findUnique: jest.fn() }, review: { findMany: jest.fn().mockResolvedValue([]) } },
}))
jest.mock('@/domains/pricing/services/pricingService', () => ({
  quoteStay: jest.fn().mockResolvedValue({ total: 230 }),
}))
jest.mock('@/shared/lib/cloudinary', () => ({
  resolveImageUrl: (img: { url: string }) => img.url,
  getImageUrl: (id: string) => `https://res.cloudinary.com/${id}`,
}))
jest.mock('@/domains/booking/services/availabilityService', () => ({
  getOfferableUnits: jest.fn(),
  getUnavailableDates: jest.fn().mockResolvedValue([]),
  getUnavailableDatesForRoom: jest.fn().mockResolvedValue([]),
}))
jest.mock('next-intl/server', () => ({
  getLocale: async () => 'pt',
  getTranslations: async () => Object.assign((key: string) => key, { raw: () => ({}) }),
}))
jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))
jest.mock('@/domains/property/components/PropertyDetailsClient', () => {
  const React = jest.requireActual('react')
  return {
    __esModule: true,
    default: (props: {
      offerableRoomIds?: string[]
      propertyOfferable?: boolean
      guests?: number
      adults?: number
      childCount?: number
      initialRoomId?: string
    }) =>
      React.createElement('div', {
        'data-initial-room': props.initialRoomId ?? '',
        'data-offerable': (props.offerableRoomIds ?? []).join(','),
        'data-property-offerable': String(props.propertyOfferable),
        'data-guests': String(props.guests ?? ''),
        'data-adults': String(props.adults ?? ''),
        'data-children': String(props.childCount ?? ''),
      }),
  }
})

const mockUnits = getOfferableUnits as jest.Mock

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    title: 'Casa M&O',
    slug: 'casa-mo',
    description: 'Casa com piscina em Parede.',
    type: 'HOUSE',
    address: 'Rua das Flores 1',
    city: 'Parede',
    country: 'PT',
    maxGuests: 4,
    bedrooms: 3,
    bathrooms: 2,
    beds: 5,
    area: 140,
    pricePerNight: 100,
    cleaningFee: 30,
    securityDeposit: 0,
    checkInTime: '15:00',
    checkOutTime: '11:00',
    cancellationPolicy: 'FLEXIBLE',
    minNights: 1,
    hasRooms: true,
    latitude: null,
    longitude: null,
    floors: 2,
    hasElevator: false,
    towelsIncluded: true,
    arrivalType: 'autonomous',
    petsAllowed: false,
    childrenAllowed: true,
    smokingAllowed: false,
    bedsConfig: null,
    bathroomType: null,
    services: null,
    licenseNumber: null,
    hostDescription: null,
    spaceDescription: null,
    accessInfo: null,
    interactionInfo: null,
    additionalInfo: null,
    parkingInfo: null,
    extraServices: null,
    houseRules: null,
    cancellationDays: null,
    rooms: [
      { id: 'r1', name: 'Quarto 1', maxGuests: 2, type: 'DOUBLE', pricePerNight: 60, images: [] },
      { id: 'r2', name: 'Quarto 2', maxGuests: 4, type: 'FAMILY', pricePerNight: 90, images: [] },
      { id: 'r3', name: 'Casa completa', maxGuests: 8, type: 'ENTIRE_PLACE', pricePerNight: 180, images: [] },
    ],
    images: [],
    amenities: [],
    reviews: [],
    owner: { id: 'u1', name: 'Gonzalo', image: null, createdAt: new Date('2025-01-01T00:00:00.000Z') },
    pricingRules: [],
    ...overrides,
  }
}

async function renderPage(searchParams: Record<string, string | string[]> = {}) {
  const element = await PropertyPage({
    params: Promise.resolve({ slug: 'casa-mo' }),
    searchParams: Promise.resolve(searchParams),
  })
  return renderToStaticMarkup(element)
}

function attr(html: string, name: string): string | undefined {
  return html.match(new RegExp(`${name}="([^"]*)"`))?.[1]
}

describe('PropertyPage — S3 offerable units', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    findUnique.mockResolvedValue(fixture())
    mockUnits.mockResolvedValue([
      { id: 'r2', type: 'FAMILY', maxGuests: 4, active: true },
    ])
  })

  it('passes only the offerable rooms for the dates and guests to the detail client', async () => {
    const html = await renderPage({
      checkIn: '2030-03-10',
      checkOut: '2030-03-12',
      guests: '3',
    })

    expect(mockUnits).toHaveBeenCalledWith(
      db,
      'p1',
      new Date('2030-03-10'),
      new Date('2030-03-12'),
      3,
      0,
    )
    expect(attr(html, 'data-offerable')).toBe('r2')
    expect(attr(html, 'data-guests')).toBe('3')
    expect(attr(html, 'data-adults')).toBe('3')
    expect(attr(html, 'data-children')).toBe('0')
  })

  it('parses adults and children and applies children to the offerability rule (S5)', async () => {
    const html = await renderPage({
      checkIn: '2030-03-10',
      checkOut: '2030-03-12',
      adults: '2',
      children: '1',
    })

    expect(mockUnits).toHaveBeenCalledWith(
      db,
      'p1',
      new Date('2030-03-10'),
      new Date('2030-03-12'),
      3,
      1,
    )
    expect(attr(html, 'data-adults')).toBe('2')
    expect(attr(html, 'data-children')).toBe('1')
    expect(attr(html, 'data-guests')).toBe('3')
  })

  it('filters by capacity without dates and never clamps the requested group to property maxGuests', async () => {
    mockUnits.mockResolvedValue([])
    findUnique.mockResolvedValue(fixture({ hasRooms: false, maxGuests: 2, rooms: [] }))

    const html = await renderPage({ guests: '5' })

    expect(mockUnits).toHaveBeenCalledWith(db, 'p1', null, null, 5, 0)
    expect(attr(html, 'data-property-offerable')).toBe('false')
  })

  it('marks a property without rooms as offerable only when the single unit is offerable', async () => {
    mockUnits.mockResolvedValue([
      { id: null, type: null, maxGuests: 4, active: true },
    ])
    findUnique.mockResolvedValue(fixture({ hasRooms: false, rooms: [] }))

    const html = await renderPage({ checkIn: '2030-03-10', checkOut: '2030-03-12', guests: '4' })

    expect(attr(html, 'data-property-offerable')).toBe('true')
  })

  it('passes no offerable rooms when none fits, while keeping the property data', async () => {
    mockUnits.mockResolvedValue([])

    const html = await renderPage({ checkIn: '2030-03-10', checkOut: '2030-03-12', guests: '9' })

    expect(attr(html, 'data-offerable')).toBe('')
    expect(mockUnits).toHaveBeenCalledWith(
      db,
      'p1',
      new Date('2030-03-10'),
      new Date('2030-03-12'),
      9,
      0,
    )
  })
})

describe('PropertyPage — S1 preselected unit from ?roomId', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    findUnique.mockResolvedValue(fixture())
    mockUnits.mockResolvedValue([{ id: 'r2', type: 'FAMILY', maxGuests: 4, active: true }])
  })

  it('preselects a valid, offerable room of the property', async () => {
    const html = await renderPage({ roomId: 'r2' })

    expect(attr(html, 'data-initial-room')).toBe('r2')
  })

  it.each([
    ['an unknown id', 'nope'],
    ['a room that is not offerable', 'r1'],
    ['an empty value', ''],
    ['a repeated parameter', ['r2', 'r2']],
  ])('ignores %s without error', async (_case, roomId) => {
    const html = await renderPage({ roomId })

    expect(attr(html, 'data-initial-room')).toBe('')
    expect(attr(html, 'data-offerable')).toBe('r2')
  })

  it('ignores roomId for a property that is not booked by rooms', async () => {
    findUnique.mockResolvedValue(fixture({ hasRooms: false }))

    const html = await renderPage({ roomId: 'r2' })

    expect(attr(html, 'data-initial-room')).toBe('')
  })
})
