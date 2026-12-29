import { searchProperties } from '../propertyService'
import { resetTables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/cloudinary-server', () => ({ deleteImage: jest.fn() }))
jest.mock('@/shared/lib/cloudinary', () => ({ getImageUrl: jest.fn() }))

const day = (s: string) => new Date(`${s}T00:00:00.000Z`)

const property = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  title: `Property ${id}`,
  slug: id,
  city: 'Parede',
  country: 'PT',
  status: 'ACTIVE',
  hasRooms: false,
  maxGuests: 4,
  minNights: 1,
  maxNights: 30,
  bedrooms: 2,
  bathrooms: 1,
  pricePerNight: 100,
  cleaningFee: 10,
  images: [],
  amenities: [],
  reviews: [],
  ...overrides,
})

const room = (id: string, propertyId: string, type: string, maxGuests: number) => ({
  id,
  propertyId,
  name: id,
  type,
  status: 'ACTIVE',
  maxGuests,
  pricePerNight: 50,
})

function seed(opts: {
  properties: Record<string, unknown>[]
  rooms?: Record<string, unknown>[]
  bookings?: Record<string, unknown>[]
  blockedDates?: Record<string, unknown>[]
  roomBlockedDates?: Record<string, unknown>[]
}) {
  resetTables({
    property: opts.properties,
    room: opts.rooms ?? [],
    booking: opts.bookings ?? [],
    blockedDate: opts.blockedDates ?? [],
    roomBlockedDate: opts.roomBlockedDates ?? [],
  })
}

const ids = async (filters: Parameters<typeof searchProperties>[0]) => {
  const result = await searchProperties(filters)
  expect(result.error).toBeNull()
  return result.data?.properties.map((p) => p.id) ?? []
}

describe('searchProperties — S1 offerable units', () => {
  it('uses the unit own maxGuests: a hasRooms property with only 2-guest rooms is not offered for 3 guests', async () => {
    seed({
      properties: [property('p1', { hasRooms: true, maxGuests: 10 })],
      rooms: [room('r1', 'p1', 'DOUBLE', 2), room('r2', 'p1', 'TWIN', 2)],
    })
    expect(await ids({ guests: 3 })).toEqual([])
    expect(await ids({ guests: 2 })).toEqual(['p1'])
  })

  it('offers the property when the whole house (ENTIRE_PLACE) fits the guests even if rooms do not', async () => {
    seed({
      properties: [property('p1', { hasRooms: true, maxGuests: 10 })],
      rooms: [
        room('r-whole', 'p1', 'ENTIRE_PLACE', 10),
        room('r1', 'p1', 'DOUBLE', 2),
      ],
    })
    expect(await ids({ guests: 3 })).toEqual(['p1'])
  })

  it('uses property maxGuests when the property has no rooms', async () => {
    seed({
      properties: [
        property('p-small', { maxGuests: 2 }),
        property('p-big', { maxGuests: 6 }),
      ],
    })
    expect(await ids({ guests: 3 })).toEqual(['p-big'])
  })

  it('enforces minNights and maxNights when dates are given', async () => {
    seed({
      properties: [property('p1', { minNights: 2, maxNights: 4 })],
    })
    expect(await ids({ checkIn: day('2026-03-10'), checkOut: day('2026-03-11') })).toEqual([])
    expect(await ids({ checkIn: day('2026-03-10'), checkOut: day('2026-03-12') })).toEqual(['p1'])
    expect(await ids({ checkIn: day('2026-03-10'), checkOut: day('2026-03-14') })).toEqual(['p1'])
    expect(await ids({ checkIn: day('2026-03-10'), checkOut: day('2026-03-15') })).toEqual([])
  })

  it('a whole-house booking hides the property (no room available); a single room booking leaves it listed via other rooms', async () => {
    const props = [property('p1', { hasRooms: true, maxGuests: 10 })]
    const rooms = [
      room('r-whole', 'p1', 'ENTIRE_PLACE', 10),
      room('r1', 'p1', 'DOUBLE', 2),
      room('r2', 'p1', 'TWIN', 2),
    ]
    const range = { checkIn: day('2026-03-10'), checkOut: day('2026-03-12'), guests: 2 }

    seed({
      properties: props,
      rooms,
      bookings: [
        { id: 'b1', propertyId: 'p1', roomId: 'r1', status: 'CONFIRMED', checkIn: day('2026-03-10'), checkOut: day('2026-03-14') },
      ],
    })
    expect(await ids(range)).toEqual(['p1'])

    seed({
      properties: props,
      rooms,
      bookings: [
        { id: 'b1', propertyId: 'p1', roomId: 'r-whole', status: 'CONFIRMED', checkIn: day('2026-03-10'), checkOut: day('2026-03-14') },
      ],
    })
    expect(await ids(range)).toEqual([])
  })

  it('a property-level block or iCal-style block hides the property; duplicate room blocks do not create false free dates', async () => {
    const props = [property('p1', { hasRooms: true, maxGuests: 10 })]
    const rooms = [
      room('r-whole', 'p1', 'ENTIRE_PLACE', 10),
      room('r1', 'p1', 'DOUBLE', 2),
    ]
    const range = { checkIn: day('2026-03-10'), checkOut: day('2026-03-12'), guests: 2 }

    seed({
      properties: props,
      rooms,
      blockedDates: [{ id: 'bd1', propertyId: 'p1', date: day('2026-03-11'), reason: 'Sync: Airbnb' }],
    })
    expect(await ids(range)).toEqual([])

    seed({
      properties: props,
      rooms,
      roomBlockedDates: [
        { id: 'rbd1', roomId: 'r1', date: day('2026-03-11') },
        { id: 'rbd2', roomId: 'r1', date: day('2026-03-11') },
        { id: 'rbd3', roomId: 'r-whole', date: day('2026-03-11') },
      ],
    })
    expect(await ids(range)).toEqual([])
  })

  it('returns only ACTIVE properties (existing query preserved)', async () => {
    seed({
      properties: [
        property('p-active', { status: 'ACTIVE' }),
        property('p-draft', { status: 'DRAFT' }),
        property('p-archived', { status: 'ARCHIVED' }),
      ],
    })
    expect(await ids({})).toEqual(['p-active'])
  })

  it('accepts adjacent checkout dates (half-open)', async () => {
    seed({
      properties: [property('p1')],
      bookings: [
        { id: 'b1', propertyId: 'p1', roomId: null, status: 'CONFIRMED', checkIn: day('2026-03-10'), checkOut: day('2026-03-12') },
      ],
    })
    expect(await ids({ checkIn: day('2026-03-12'), checkOut: day('2026-03-14') })).toEqual(['p1'])
  })
})
