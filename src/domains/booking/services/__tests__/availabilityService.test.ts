import {
  checkAvailability,
  checkRoomAvailability,
  evaluateBookingOption,
  getOfferableUnits,
  getUnavailableDates,
  getUnavailableDatesForRoom,
} from '../availabilityService'
import { db } from '@/shared/lib/db'
import { resetTables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))

const day = (s: string) => new Date(`${s}T00:00:00.000Z`)

interface SeedOptions {
  properties?: Record<string, unknown>[]
  rooms?: Record<string, unknown>[]
  bookings?: Record<string, unknown>[]
  blockedDates?: Record<string, unknown>[]
  roomBlockedDates?: Record<string, unknown>[]
}

function seed(opts: SeedOptions) {
  resetTables({
    property: opts.properties ?? [],
    room: opts.rooms ?? [],
    booking: opts.bookings ?? [],
    blockedDate: opts.blockedDates ?? [],
    roomBlockedDate: opts.roomBlockedDates ?? [],
  })
}

const property = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  status: 'ACTIVE',
  hasRooms: false,
  maxGuests: 4,
  minNights: 1,
  maxNights: 30,
  ...overrides,
})

const room = (id: string, type = 'DOUBLE', maxGuests = 2, overrides: Record<string, unknown> = {}) => ({
  id,
  propertyId: 'p1',
  type,
  status: 'ACTIVE',
  maxGuests,
  ...overrides,
})

const booking = (
  id: string,
  checkIn: string,
  checkOut: string,
  overrides: Record<string, unknown> = {},
) => ({
  id,
  propertyId: 'p1',
  roomId: null,
  status: 'CONFIRMED',
  checkIn: day(checkIn),
  checkOut: day(checkOut),
  ...overrides,
})

const block = (id: string, date: string, overrides: Record<string, unknown> = {}) => ({
  id,
  propertyId: 'p1',
  date: day(date),
  reason: null,
  ...overrides,
})

const roomBlock = (id: string, roomId: string, date: string, overrides: Record<string, unknown> = {}) => ({
  id,
  roomId,
  date: day(date),
  reason: null,
  ...overrides,
})

// ─── Single-unit / legacy property behaviour ─────────────────────────────────

describe('checkAvailability — property without rooms', () => {
  const p = property({ hasRooms: false })

  it('returns false when the property is missing or not ACTIVE', async () => {
    seed({ properties: [] })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(false)

    seed({ properties: [property({ status: 'DRAFT' })] })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(false)
  })

  it('returns true when no bookings or blocks overlap', async () => {
    seed({ properties: [p] })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(true)
  })

  it.each([
    ['PENDING', true],
    ['CONFIRMED', true],
    ['CANCELLED', false],
    ['COMPLETED', false],
  ])('a %s booking overlapping is blocking=%s', async (status, blocked) => {
    seed({
      properties: [p],
      bookings: [booking('b1', '2026-03-11', '2026-03-20', { status })],
    })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(!blocked)
  })

  it('keeps an expired PENDING hold blocking until a late payment cannot double-book (Stripe PaymentIntent does not expire)', async () => {
    seed({
      properties: [p],
      bookings: [
        booking('b1', '2026-03-11', '2026-03-20', {
          status: 'PENDING',
          expiresAt: day('2020-01-01'),
        }),
      ],
    })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(false)
  })

  it('treats adjacent dates as free (check-out day is half-open)', async () => {
    seed({
      properties: [p],
      bookings: [booking('b1', '2026-03-10', '2026-03-12')],
    })
    expect(await checkAvailability('p1', day('2026-03-12'), day('2026-03-14'))).toBe(true)
    expect(await checkAvailability('p1', day('2026-03-08'), day('2026-03-10'))).toBe(true)
  })

  it('a property-level BlockedDate blocks a night in range but not the check-out day', async () => {
    seed({ properties: [p], blockedDates: [block('bd1', '2026-03-11')] })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(false)
    expect(await checkAvailability('p1', day('2026-03-12'), day('2026-03-14'))).toBe(true)
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-11'))).toBe(true)
  })

  it('an iCal-imported BlockedDate (reason Sync) blocks exactly like a manual block', async () => {
    seed({
      properties: [p],
      blockedDates: [block('bd1', '2026-03-11', { reason: 'Sync: Airbnb' })],
    })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(false)
  })

  it('duplicate block rows never change availability or multiply unavailable dates', async () => {
    seed({
      properties: [p],
      blockedDates: [
        block('bd1', '2026-03-11'),
        block('bd2', '2026-03-11'),
        block('bd3', '2026-03-11'),
      ],
    })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(false)
    expect((await getUnavailableDates('p1')).map((d) => d.toISOString())).toEqual([
      '2026-03-11T00:00:00.000Z',
    ])
  })
})

// ─── Capacity and stay rules (S1) ────────────────────────────────────────────

describe('unit offerability — capacity and min/max nights', () => {
  it('enforces maxGuests for a property without rooms', async () => {
    seed({ properties: [property({ maxGuests: 2, hasRooms: false })] })
    const start = day('2026-03-10')
    const end = day('2026-03-12')
    expect(await checkAvailability('p1', start, end, 2)).toBe(true)
    expect(await checkAvailability('p1', start, end, 3)).toBe(false)
  })

  it('uses each room own maxGuests, not the property maxGuests, for a hasRooms property', async () => {
    seed({
      properties: [property({ hasRooms: true, maxGuests: 10 })],
      rooms: [
        room('r-whole', 'ENTIRE_PLACE', 10),
        room('r-small', 'DOUBLE', 2),
        room('r-big', 'FAMILY', 4),
      ],
    })
    const start = day('2026-03-10')
    const end = day('2026-03-12')

    expect(await checkRoomAvailability('r-small', start, end, 3)).toBe(false)
    expect(await checkRoomAvailability('r-big', start, end, 3)).toBe(true)
    expect(await checkRoomAvailability('r-whole', start, end, 3)).toBe(true)

    // Property offerable while at least one unit fits the guests
    expect(await checkAvailability('p1', start, end, 3)).toBe(true)

    // Only small rooms → the property itself is not listed for 3 guests
    seed({
      properties: [property({ hasRooms: true, maxGuests: 10 })],
      rooms: [room('r-small', 'DOUBLE', 2), room('r-small-2', 'TWIN', 2)],
    })
    expect(await checkAvailability('p1', start, end, 3)).toBe(false)
    expect(await checkAvailability('p1', start, end, 2)).toBe(true)
  })

  it('ignores inactive rooms and an inactive room itself is not offerable', async () => {
    seed({
      properties: [property({ hasRooms: true })],
      rooms: [
        room('r-inactive', 'ENTIRE_PLACE', 10, { status: 'INACTIVE' }),
        room('r-active', 'DOUBLE', 2),
      ],
    })
    const start = day('2026-03-10')
    const end = day('2026-03-12')
    expect(await checkRoomAvailability('r-inactive', start, end, 2)).toBe(false)
    expect(await checkAvailability('p1', start, end, 3)).toBe(false)
    expect(await checkAvailability('p1', start, end, 2)).toBe(true)
  })

  it('enforces property minNights and maxNights on every unit', async () => {
    seed({
      properties: [property({ hasRooms: true, minNights: 2, maxNights: 3 })],
      rooms: [room('r1', 'DOUBLE', 2)],
    })
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-11'))).toBe(false)
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-12'))).toBe(true)
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-13'))).toBe(true)
    expect(await checkAvailability('p1', day('2026-03-10'), day('2026-03-14'))).toBe(false)
    expect(await checkRoomAvailability('r1', day('2026-03-10'), day('2026-03-11'))).toBe(false)
  })
})

// ─── Whole house ↔ rooms and property-level ↔ room matrix (S2) ───────────────

describe('whole house ↔ rooms vs property-level bookings and blocks', () => {
  const house = property({ hasRooms: true, maxGuests: 10 })
  const rooms = [
    room('r-whole', 'ENTIRE_PLACE', 10),
    room('r1', 'DOUBLE', 2),
    room('r2', 'TWIN', 2),
  ]
  const target = day('2026-03-10')
  const end = day('2026-03-12')

  it.each([
    [
      'whole-house booking (ENTIRE_PLACE room) blocks a room',
      { bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r-whole' })] },
      'r1',
      false,
    ],
    [
      'room booking blocks the whole house',
      { bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r1' })] },
      'r-whole',
      false,
    ],
    [
      'room booking leaves a sibling room available',
      { bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r1' })] },
      'r2',
      true,
    ],
    [
      'property-level booking (roomId null) blocks an individual room',
      { bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: null })] },
      'r1',
      false,
    ],
    [
      'property-level booking blocks the whole house',
      { bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: null })] },
      'r-whole',
      false,
    ],
    [
      'property-level BlockedDate blocks an individual room',
      { blockedDates: [block('bd1', '2026-03-11')] },
      'r1',
      false,
    ],
    [
      'property-level BlockedDate blocks the whole house',
      { blockedDates: [block('bd1', '2026-03-11')] },
      'r-whole',
      false,
    ],
    [
      'iCal-style property BlockedDate (reason Sync) blocks an individual room',
      { blockedDates: [block('bd1', '2026-03-11', { reason: 'Sync: Booking' })] },
      'r1',
      false,
    ],
    [
      'room block blocks its own room',
      { roomBlockedDates: [roomBlock('rbd1', 'r1', '2026-03-11')] },
      'r1',
      false,
    ],
    [
      'room block blocks the whole house (any room block makes the whole house unavailable)',
      { roomBlockedDates: [roomBlock('rbd1', 'r1', '2026-03-11')] },
      'r-whole',
      false,
    ],
    [
      'room block leaves a sibling room available',
      { roomBlockedDates: [roomBlock('rbd1', 'r1', '2026-03-11')] },
      'r2',
      true,
    ],
    [
      'iCal-style RoomBlockedDate (reason Sync) on a room blocks the whole house',
      { roomBlockedDates: [roomBlock('rbd1', 'r1', '2026-03-11', { reason: 'Sync: Airbnb' })] },
      'r-whole',
      false,
    ],
    [
      'whole-house RoomBlockedDate on the ENTIRE_PLACE room blocks every room',
      { roomBlockedDates: [roomBlock('rbd1', 'r-whole', '2026-03-11')] },
      'r1',
      false,
    ],
    [
      'whole-house RoomBlockedDate on the ENTIRE_PLACE room blocks the whole house itself',
      { roomBlockedDates: [roomBlock('rbd1', 'r-whole', '2026-03-11')] },
      'r-whole',
      false,
    ],
    [
      'duplicate room block rows are still just a block',
      {
        roomBlockedDates: [
          roomBlock('rbd1', 'r1', '2026-03-11'),
          roomBlock('rbd2', 'r1', '2026-03-11'),
          roomBlock('rbd3', 'r1', '2026-03-11'),
        ],
      },
      'r1',
      false,
    ],
  ])('%s', async (_name, fixtures, roomId, expected) => {
    seed({ properties: [house], rooms, ...fixtures })
    const result = await checkRoomAvailability(roomId as string, target, end)
    expect(result).toBe(expected)
  })

  it('property-level availability requires at least one free unit: a room booking leaves the property available via a sibling, a whole-house booking does not', async () => {
    seed({
      properties: [house],
      rooms,
      bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r1' })],
    })
    expect(await checkAvailability('p1', target, end)).toBe(true)

    seed({
      properties: [house],
      rooms,
      bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r-whole' })],
    })
    expect(await checkAvailability('p1', target, end)).toBe(false)

    seed({
      properties: [house],
      rooms,
      bookings: [
        booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r1' }),
        booking('b2', '2026-03-10', '2026-03-14', { roomId: 'r2' }),
      ],
    })
    expect(await checkAvailability('p1', target, end)).toBe(false)
  })

  it('half-open adjacent check-out dates stay free in both directions across whole house and rooms', async () => {
    seed({
      properties: [house],
      rooms,
      bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r-whole' })],
    })
    expect(await checkRoomAvailability('r1', day('2026-03-14'), day('2026-03-16'))).toBe(true)
    expect(await checkRoomAvailability('r-whole', day('2026-03-14'), day('2026-03-16'))).toBe(true)
    expect(await checkAvailability('p1', day('2026-03-14'), day('2026-03-16'))).toBe(true)
  })

  it('hasRooms with no ACTIVE rooms is not offerable at all', async () => {
    seed({
      properties: [house],
      rooms: [room('r1', 'DOUBLE', 2, { status: 'INACTIVE' })],
    })
    expect(await checkAvailability('p1', target, end)).toBe(false)
  })
})

// ─── Unavailable dates listing — derived from the same rule ──────────────────

describe('getUnavailableDates and getUnavailableDatesForRoom', () => {
  const iso = (dates: Date[]) => dates.map((d) => d.toISOString())

  it('lists exact half-open booking nights and dedupes overlapping blocks (property without rooms)', async () => {
    seed({
      properties: [property({ hasRooms: false })],
      bookings: [booking('b1', '2026-03-10', '2026-03-12')],
      blockedDates: [
        block('bd1', '2026-03-12'),
        block('bd2', '2026-03-12'),
        block('bd3', '2026-03-20', { reason: 'Sync: Airbnb' }),
      ],
    })
    expect(iso(await getUnavailableDates('p1'))).toEqual([
      '2026-03-10T00:00:00.000Z',
      '2026-03-11T00:00:00.000Z',
      '2026-03-12T00:00:00.000Z',
      '2026-03-20T00:00:00.000Z',
    ])
  })

  it('for a hasRooms property it lists dates only when no active unit is free', async () => {
    const house = property({ hasRooms: true })
    const rooms = [
      room('r-whole', 'ENTIRE_PLACE', 10),
      room('r1', 'DOUBLE', 2),
      room('r2', 'TWIN', 2),
    ]
    const dateRange = day('2026-03-10')
    const dateEnd = day('2026-03-12')

    // One room booked → sibling room still free → property not unavailable
    seed({
      properties: [house],
      rooms,
      bookings: [booking('b1', '2026-03-10', '2026-03-14', { roomId: 'r1' })],
    })
    expect(await checkAvailability('p1', dateRange, dateEnd)).toBe(true)
    // The blocked dates of the free sibling are not returned; none are unavailable for the property
    expect(iso(await getUnavailableDates('p1'))).toEqual([])

    // Whole house booked → every room unavailable → all booking nights returned
    seed({
      properties: [house],
      rooms,
      bookings: [booking('b1', '2026-03-10', '2026-03-12', { roomId: 'r-whole' })],
    })
    expect(iso(await getUnavailableDates('p1'))).toEqual([
      '2026-03-10T00:00:00.000Z',
      '2026-03-11T00:00:00.000Z',
    ])

    // A property-level block makes every unit unavailable
    seed({ properties: [house], rooms, blockedDates: [block('bd1', '2026-03-11')] })
    expect(iso(await getUnavailableDates('p1'))).toEqual(['2026-03-11T00:00:00.000Z'])
  })

  it.each([
    ['r1', ['2026-03-10', '2026-03-11', '2026-03-20', '2026-03-21', '2026-03-25', '2026-03-26', '2026-03-30', '2026-04-10', '2026-04-12']],
    ['r-whole', ['2026-03-10', '2026-03-11', '2026-03-20', '2026-03-21', '2026-03-25', '2026-03-26', '2026-03-30', '2026-04-05', '2026-04-06', '2026-04-10', '2026-04-11', '2026-04-12']],
    ['r2', ['2026-03-20', '2026-03-21', '2026-03-25', '2026-03-26', '2026-03-30', '2026-04-05', '2026-04-06', '2026-04-11', '2026-04-12']],
  ])('room %s gets every event that blocks it under S2 (plus adjacent half-open boundaries)', async (roomId, expectedDates) => {
    seed({
      properties: [property({ hasRooms: true })],
      rooms: [
        room('r-whole', 'ENTIRE_PLACE', 10),
        room('r1', 'DOUBLE', 2),
        room('r2', 'TWIN', 2),
      ],
      bookings: [
        booking('b1', '2026-03-10', '2026-03-12', { roomId: 'r1' }),
        booking('b2', '2026-04-05', '2026-04-07', { roomId: 'r2' }),
        booking('b3', '2026-03-20', '2026-03-22', { roomId: 'r-whole' }),
        booking('b4', '2026-03-25', '2026-03-27', { roomId: null }),
      ],
      blockedDates: [block('bd1', '2026-03-30')],
      roomBlockedDates: [
        roomBlock('rbd1', 'r1', '2026-04-10'),
        roomBlock('rbd1-dup', 'r1', '2026-04-10'),
        roomBlock('rbd2', 'r2', '2026-04-11'),
        roomBlock('rbd3', 'r-whole', '2026-04-12', { reason: 'Sync: Airbnb' }),
      ],
    })
    const dates = iso(await getUnavailableDatesForRoom(roomId))
    expect(dates).toEqual(expectedDates.map((d) => `${d}T00:00:00.000Z`))
  })

  it('returns no dates for an unknown room or missing/inactive property', async () => {
    seed({ properties: [property({ status: 'DRAFT' })] })
    expect(await getUnavailableDates('p1')).toEqual([])
    expect(await getUnavailableDatesForRoom('missing')).toEqual([])
  })
})

describe('childrenAllowed rule (S5)', () => {
  const noChildren = property({ childrenAllowed: false, maxGuests: 4 })

  it('offers no unit to a group with children when childrenAllowed is false', async () => {
    seed({ properties: [noChildren] })

    expect(
      await getOfferableUnits(db, 'p1', day('2026-03-10'), day('2026-03-12'), 2, 1),
    ).toEqual([])
    expect(
      await getOfferableUnits(db, 'p1', day('2026-03-10'), day('2026-03-12'), 2, 0),
    ).toHaveLength(1)
  })

  it('applies the same rule to rooms of a hasRooms property', async () => {
    seed({
      properties: [property({ hasRooms: true, childrenAllowed: false, maxGuests: 10 })],
      rooms: [room('r1', 'DOUBLE', 2)],
    })

    expect(await getOfferableUnits(db, 'p1', null, null, 2, 1)).toEqual([])
    expect(await getOfferableUnits(db, 'p1', null, null, 2, 0)).toHaveLength(1)
  })

  it('evaluateBookingOption rejects children with children_not_allowed and accepts adults only', async () => {
    seed({ properties: [noChildren] })
    const base = {
      propertyId: 'p1',
      checkIn: day('2026-03-10'),
      checkOut: day('2026-03-12'),
      guestCount: 2,
    }

    expect(await evaluateBookingOption(db, { ...base, children: 1 })).toMatchObject({
      available: false,
      reason: 'children_not_allowed',
    })
    expect(await evaluateBookingOption(db, { ...base, children: 0 })).toMatchObject({
      available: true,
    })
  })
})
