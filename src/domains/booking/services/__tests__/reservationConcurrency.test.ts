import { createReservation, createManualBooking, updateReservation } from '../reservationService'
import { db } from '@/shared/lib/db'

jest.mock('@/domains/invoicing/services/invoiceCancellationService', () => ({ syncInvoiceWithBooking: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    room: { findFirst: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
    booking: { findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn() },
    blockedDate: { findMany: jest.fn() },
    roomBlockedDate: { findMany: jest.fn(), findFirst: jest.fn() },
    searchEvent: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}))
jest.mock('@/domains/pricing/services/pricingService', () => ({
  calculateTotalPrice: jest.fn().mockResolvedValue({ pricePerNight: 100, totalPrice: 400 }),
}))

const mockDb = db as unknown as {
  property: { findUnique: jest.Mock }
  room: { findFirst: jest.Mock; findMany: jest.Mock; findUnique: jest.Mock }
  booking: { findMany: jest.Mock; findFirst: jest.Mock; findUnique: jest.Mock; create: jest.Mock }
  blockedDate: { findMany: jest.Mock }
  roomBlockedDate: { findMany: jest.Mock; findFirst: jest.Mock }
  searchEvent: { updateMany: jest.Mock }
  $transaction: jest.Mock
}

type StoredBooking = { id?: string; propertyId: string; roomId: string | null; checkIn: Date; checkOut: Date; status: string }

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

/**
 * In-memory Postgres stand-in. `pg_advisory_xact_lock` (taken through tx.$executeRaw)
 * is a real per-key mutex held until the transaction ends. Every read/write yields to
 * the event loop, so without the lock two transactions interleave between the
 * conflict check and the insert — exactly the double-booking race.
 */
function makeFakeDatabase(initialBookings: StoredBooking[] = []) {
  const bookings: StoredBooking[] = initialBookings.map((b) => ({ ...b }))
  const events: string[] = []
  const lockQueues = new Map<string, Promise<void>>()
  const propertyOf = (id: string) => ({
    id,
    status: 'ACTIVE',
    hasRooms: false,
    maxGuests: 10,
    minNights: 1,
    maxNights: 30,
    cleaningFee: 0,
    securityDeposit: 0,
    currency: 'EUR',
  })

  const findOverlapping = (where: {
    propertyId?: string
    status?: { in: string[] }
    checkIn?: { lt: Date }
    checkOut?: { gt: Date }
  }) =>
    bookings.filter(
      (b) =>
        (!where.propertyId || b.propertyId === where.propertyId) &&
        (!where.status || where.status.in.includes(b.status)) &&
        (!where.checkIn || b.checkIn < where.checkIn.lt) &&
        (!where.checkOut || b.checkOut > where.checkOut.gt),
    )

  mockDb.property.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    propertyOf(where.id),
  )
  mockDb.room.findMany.mockResolvedValue([])
  mockDb.blockedDate.findMany.mockResolvedValue([])
  mockDb.roomBlockedDate.findMany.mockResolvedValue([])
  mockDb.booking.findMany.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    findOverlapping(where),
  )
  mockDb.booking.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
    where.id ? (bookings.find((b) => b.id === where.id) ?? null) : null,
  )

  mockDb.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
    const releases: Array<() => void> = []
    const tx = {
      property: {
        findUnique: async ({ where }: { where: { id: string } }) => propertyOf(where.id),
      },
      $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
        events.push(`lock:${strings.join('?')}:${values.join(',')}`)
        const key = String(values[0])
        const previous = lockQueues.get(key) ?? Promise.resolve()
        let release!: () => void
        const mine = new Promise<void>((resolve) => (release = resolve))
        lockQueues.set(key, previous.then(() => mine))
        await previous
        releases.push(release)
        return 1
      },
      booking: {
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          events.push('conflict-check')
          await tick()
          return findOverlapping(where)
        },
        findFirst: async ({ where }: { where: { propertyId?: string; checkIn: { lt: Date }; checkOut: { gt: Date } } }) => {
          await tick()
          return (
            bookings.find(
              (b) =>
                b.propertyId === where.propertyId &&
                ['PENDING', 'CONFIRMED'].includes(b.status) &&
                b.checkIn < where.checkIn.lt &&
                b.checkOut > where.checkOut.gt,
            ) ?? null
          )
        },
        findUnique: async ({ where }: { where: { id?: string; confirmationCode?: string } }) => {
          await tick()
          if (where.id) return bookings.find((b) => b.id === where.id) ?? null
          return null
        },
        create: async ({ data }: { data: StoredBooking & { confirmationCode: string } }) => {
          events.push('insert')
          await tick()
          const stored = {
            id: `b${bookings.length + 1}`,
            propertyId: data.propertyId,
            roomId: data.roomId ?? null,
            checkIn: data.checkIn,
            checkOut: data.checkOut,
            status: data.status,
          }
          bookings.push(stored)
          return { id: stored.id, confirmationCode: data.confirmationCode }
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          events.push('update')
          await tick()
          const stored = bookings.find((b) => b.id === where.id)
          if (!stored) throw new Error('Record not found')
          Object.assign(stored, data)
          return {
            ...stored,
            property: { id: stored.propertyId },
            room: stored.roomId ? { id: stored.roomId, type: stored.roomId === 'r-whole' ? 'ENTIRE_PLACE' : 'DOUBLE' } : null,
          }
        },
      },
      room: {
        findUnique: async () => null,
        findMany: async () => [],
      },
      blockedDate: { findMany: async () => [] },
      roomBlockedDate: {
        findMany: async () => [],
        findFirst: async () => null,
        createMany: async ({ data }: { data: unknown[] }) => ({ count: data.length }),
        deleteMany: async () => ({ count: 0 }),
      },
    }
    try {
      return await fn(tx)
    } finally {
      releases.forEach((release) => release())
    }
  })

  return { bookings, events }
}

const dates = {
  checkIn: new Date('2025-03-10T00:00:00.000Z'),
  checkOut: new Date('2025-03-14T00:00:00.000Z'),
}

const reservationInput = {
  propertyId: 'prop-1',
  guestName: 'Ana',
  guestEmail: 'ana@example.com',
  guestPhone: '+351900000000',
  guestCount: 2,
  ...dates,
}

const manualInput = {
  propertyId: 'prop-1',
  guestName: 'Rui',
  guestEmail: 'rui@example.com',
  guestCount: 2,
  pricePerNight: 100,
  cleaningFee: 0,
  securityDeposit: 0,
  paymentStatus: 'UNPAID' as const,
  ...dates,
}

beforeEach(() => {
  jest.clearAllMocks()
  mockDb.property.findUnique.mockResolvedValue({
    status: 'ACTIVE',
    hasRooms: false,
    maxGuests: 10,
    minNights: 1,
    maxNights: 30,
    cleaningFee: 0,
    securityDeposit: 0,
    currency: 'EUR',
  })
})

describe('createReservation — per-property serialisation (S19)', () => {
  it('takes pg_advisory_xact_lock(hashtext(propertyId)) before the conflict check', async () => {
    const { events } = makeFakeDatabase()

    await createReservation(reservationInput)

    expect(events[0]).toMatch(/^lock:.*pg_advisory_xact_lock\(hashtext\(\?\)\)[\s\S]*:prop-1$/)
    expect(events.indexOf('conflict-check')).toBeGreaterThan(0)
  })

  it('rejects the second of two simultaneous overlapping bookings and stores only one', async () => {
    const { bookings } = makeFakeDatabase()

    const results = await Promise.allSettled([
      createReservation({ ...reservationInput, guestName: 'Ana' }),
      createReservation({ ...reservationInput, guestName: 'Bia' }),
    ])

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason.message).toBe('The selected option is not available for these dates')
    expect(bookings).toHaveLength(1)
  })

  it('does not serialise bookings of different properties against each other', async () => {
    const { bookings, events } = makeFakeDatabase()

    const results = await Promise.allSettled([
      createReservation({ ...reservationInput, propertyId: 'prop-1' }),
      createReservation({ ...reservationInput, propertyId: 'prop-2' }),
    ])

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true)
    expect(bookings.map((b) => b.propertyId).sort()).toEqual(['prop-1', 'prop-2'])
    expect(events.filter((e) => e.startsWith('lock:'))).toHaveLength(2)
  })
})

describe('updateReservation reactivation — per-property serialisation (S4)', () => {
  const cancelledBooking = (id: string): StoredBooking => ({
    id,
    propertyId: 'prop-1',
    roomId: null,
    checkIn: dates.checkIn,
    checkOut: dates.checkOut,
    status: 'CANCELLED',
  })

  it('takes pg_advisory_xact_lock(hashtext(propertyId)) before the reactivation conflict check', async () => {
    const { events } = makeFakeDatabase([cancelledBooking('b-old')])

    await updateReservation('b-old', { status: 'CONFIRMED' })

    expect(events[0]).toMatch(/^lock:.*pg_advisory_xact_lock\(hashtext\(\?\)\)[\s\S]*:prop-1$/)
    expect(events.indexOf('conflict-check')).toBeGreaterThan(0)
  })

  it('serialises a reactivation against a simultaneous overlapping creation, keeping only one active booking', async () => {
    const { bookings } = makeFakeDatabase([cancelledBooking('b-old')])

    const results = await Promise.allSettled([
      updateReservation('b-old', { status: 'CONFIRMED' }),
      createReservation({ ...reservationInput, guestName: 'Bia' }),
    ])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1)
    const active = bookings.filter((b) => ['PENDING', 'CONFIRMED'].includes(b.status))
    expect(active).toHaveLength(1)
  })
})

describe('createManualBooking — per-property serialisation (S19)', () => {
  it('takes pg_advisory_xact_lock(hashtext(propertyId)) before the conflict check', async () => {
    const { events } = makeFakeDatabase()

    await createManualBooking(manualInput)

    expect(events[0]).toMatch(/^lock:.*pg_advisory_xact_lock\(hashtext\(\?\)\)[\s\S]*:prop-1$/)
    expect(events.indexOf('conflict-check')).toBeGreaterThan(0)
  })

  it('rejects the second of two simultaneous overlapping manual bookings', async () => {
    const { bookings } = makeFakeDatabase()

    const results = await Promise.allSettled([
      createManualBooking({ ...manualInput, guestName: 'Rui' }),
      createManualBooking({ ...manualInput, guestName: 'Sara' }),
    ])

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason.message).toBe('Não há disponibilidade para as datas selecionadas.')
    expect(bookings).toHaveLength(1)
  })

  it('a manual booking and an online reservation for the same dates also serialise', async () => {
    const { bookings } = makeFakeDatabase()

    const results = await Promise.allSettled([
      createManualBooking(manualInput),
      createReservation(reservationInput),
    ])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(bookings).toHaveLength(1)
  })
})
