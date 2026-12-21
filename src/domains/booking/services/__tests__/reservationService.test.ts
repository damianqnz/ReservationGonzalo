import { generateConfirmationCode, createReservation, cancelReservation, updateReservation } from '../reservationService'
import { db } from '@/shared/lib/db'
import { checkRoomAvailability } from '../availabilityService'
import { randomInt } from 'crypto'

jest.mock('crypto', () => {
  const actual = jest.requireActual<typeof import('crypto')>('crypto')
  return { ...actual, randomInt: jest.fn(actual.randomInt) }
})
jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    room: { findFirst: jest.fn() },
    booking: { update: jest.fn() },
    searchEvent: { updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}))
jest.mock('../availabilityService', () => ({
  checkAvailability: jest.fn(),
  checkRoomAvailability: jest.fn(),
}))
jest.mock('@/domains/pricing/services/pricingService', () => ({
  calculateTotalPrice: jest.fn().mockResolvedValue({ pricePerNight: 100, totalPrice: 400 }),
}))

const mockDb = db as jest.Mocked<typeof db>

// generateConfirmationCode is a pure function with no DB dependencies.

describe('generateConfirmationCode', () => {
  it('returns a string in RG-XXXXXX format', () => {
    const code = generateConfirmationCode()
    expect(code).toMatch(/^RG-[A-Z0-9]{6}$/)
  })

  it('generates codes of consistent length (9 chars: "RG-" + 6)', () => {
    for (let i = 0; i < 20; i++) {
      expect(generateConfirmationCode()).toHaveLength(9)
    }
  })

  it('only contains uppercase letters and digits after the prefix', () => {
    for (let i = 0; i < 50; i++) {
      const suffix = generateConfirmationCode().slice(3) // remove "RG-"
      expect(suffix).toMatch(/^[A-Z0-9]+$/)
    }
  })

  it('generates different codes on successive calls (probabilistic)', () => {
    const codes = new Set(Array.from({ length: 50 }, () => generateConfirmationCode()))
    // With 36^6 = ~2.1B combinations, 50 calls producing any duplicates would be extraordinary
    expect(codes.size).toBeGreaterThan(40)
  })
})

describe('generateConfirmationCode — CSPRNG (S17)', () => {
  afterEach(() => jest.restoreAllMocks())

  it('draws every character from crypto.randomInt over the 36-char alphabet, never Math.random', () => {
    const mathRandom = jest.spyOn(Math, 'random')
    ;(randomInt as jest.Mock).mockClear()

    generateConfirmationCode()

    expect(randomInt).toHaveBeenCalledTimes(6)
    expect((randomInt as jest.Mock).mock.calls.every(([max]) => max === 36)).toBe(true)
    expect(mathRandom).not.toHaveBeenCalled()
  })

  it('maps the drawn indexes onto A-Z0-9 keeping the RG- prefix', () => {
    ;[0, 1, 25, 26, 35, 10].forEach((n) => (randomInt as jest.Mock).mockReturnValueOnce(n))
    expect(generateConfirmationCode()).toBe('RG-ABZ09K')
  })
})

describe('createReservation — confirmation code collisions (S17)', () => {
  beforeEach(() => jest.clearAllMocks())

  function envWithCodes(existing: (code: string) => boolean) {
    const create = jest.fn().mockResolvedValue({ id: 'b1' })
    const findUnique = jest.fn(async ({ where }: { where: { confirmationCode: string } }) =>
      existing(where.confirmationCode) ? { id: 'taken' } : null,
    )
    mockCreateEnv('DOUBLE', {
      $executeRaw: jest.fn(),
      booking: { findFirst: jest.fn().mockResolvedValue(null), findUnique, create },
      roomBlockedDate: { findFirst: jest.fn().mockResolvedValue(null) },
    })
    return { create, findUnique }
  }

  it('retries with a new code when the first ones are already taken', async () => {
    ;[0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2].forEach((n) =>
      (randomInt as jest.Mock).mockReturnValueOnce(n),
    )
    const { create } = envWithCodes((code) => code === 'RG-AAAAAA' || code === 'RG-BBBBBB')

    await createReservation(input)

    expect(create.mock.calls[0][0].data.confirmationCode).toBe('RG-CCCCCC')
  })

  it('fails without inserting when every attempt collides', async () => {
    const { create } = envWithCodes(() => true)

    await expect(createReservation(input)).rejects.toThrow('Could not generate a unique confirmation code')
    expect(create).not.toHaveBeenCalled()
  })
})

// ─── whole house ↔ rooms (S14) ────────────────────────────────────────────────

const input = {
  propertyId: 'prop-1',
  roomId: 'house',
  guestName: 'Ana',
  guestEmail: 'ana@example.com',
  guestPhone: '+351900000000',
  guestCount: 2,
  checkIn: new Date('2025-01-10T00:00:00.000Z'),
  checkOut: new Date('2025-01-14T00:00:00.000Z'),
}

function mockCreateEnv(roomType: 'ENTIRE_PLACE' | 'DOUBLE', tx: Record<string, unknown>) {
  ;(mockDb.property.findUnique as jest.Mock).mockResolvedValue({
    status: 'ACTIVE', maxGuests: 10, minNights: 1, maxNights: 30,
    cleaningFee: 0, securityDeposit: 0, currency: 'EUR',
  })
  ;(mockDb.room.findFirst as jest.Mock).mockResolvedValue({ id: 'house', maxGuests: 10, type: roomType })
  ;(checkRoomAvailability as jest.Mock).mockResolvedValue(true)
  ;(mockDb.$transaction as jest.Mock).mockImplementation((fn: (t: unknown) => unknown) =>
    fn({ $executeRaw: jest.fn(), ...tx }),
  )
}

describe('createReservation — whole house vs rooms', () => {
  beforeEach(() => jest.clearAllMocks())

  it('throws the conflict error when a sibling room is booked for overlapping nights', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 'sibling-booking' })
    const create = jest.fn()
    mockCreateEnv('ENTIRE_PLACE', { booking: { findFirst, create } })

    await expect(createReservation(input)).rejects.toThrow('The selected option is not available for these dates')
    expect(create).not.toHaveBeenCalled()
    expect(findFirst.mock.calls[0][0].where.OR).toEqual(
      expect.arrayContaining([
        { roomId: 'house' },
        { room: { propertyId: 'prop-1', type: { not: 'ENTIRE_PLACE' }, status: 'ACTIVE' } },
      ]),
    )
  })

  it('an individual room also conflicts with a whole-house booking (reverse direction)', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 'x' })
    mockCreateEnv('DOUBLE', { booking: { findFirst, create: jest.fn() } })

    await expect(createReservation(input)).rejects.toThrow(
      'The selected option is not available for these dates',
    )
    const where = findFirst.mock.calls[0][0].where
    expect(where.OR).toEqual(
      expect.arrayContaining([
        { roomId: 'house' },
        { room: { propertyId: 'prop-1', type: 'ENTIRE_PLACE', status: 'ACTIVE' } },
      ]),
    )
  })

  it('an individual room is rejected when a sibling block row exists (whole-house booking in flight)', async () => {
    const create = jest.fn()
    mockCreateEnv('DOUBLE', {
      booking: { findFirst: jest.fn().mockResolvedValue(null), create },
      roomBlockedDate: { findFirst: jest.fn().mockResolvedValue({ id: 'block-1' }) },
    })

    await expect(createReservation(input)).rejects.toThrow(
      'The selected option is not available for these dates',
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('booking the whole house blocks the sibling rooms (regression)', async () => {
    const createMany = jest.fn()
    const tx = {
      booking: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'b1' }),
      },
      room: { findMany: jest.fn().mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]) },
      roomBlockedDate: { createMany },
    }
    mockCreateEnv('ENTIRE_PLACE', tx)

    await createReservation(input)
    const data = createMany.mock.calls[0][0].data
    expect(data).toHaveLength(8) // 2 rooms x 4 nights
    expect(data.map((d: { roomId: string }) => d.roomId)).toEqual(expect.arrayContaining(['r1', 'r2']))
  })
})

describe('cancelling a whole-house reservation frees the sibling rooms', () => {
  beforeEach(() => jest.clearAllMocks())

  const booking = {
    id: 'b1',
    checkIn: new Date('2025-01-10T00:00:00.000Z'),
    checkOut: new Date('2025-01-14T00:00:00.000Z'),
    property: { id: 'prop-1' },
    room: { id: 'house', type: 'ENTIRE_PLACE' },
  }

  function mockTx(result: object, previousStatus = 'CONFIRMED') {
    const deleteMany = jest.fn()
    const update = jest.fn().mockResolvedValue(result)
    const findUnique = jest.fn().mockResolvedValue({ status: previousStatus })
    ;(mockDb.$transaction as jest.Mock).mockImplementation((fn: (t: unknown) => unknown) =>
      fn({ booking: { update, findUnique }, roomBlockedDate: { deleteMany } }),
    )
    return { deleteMany, update, findUnique }
  }

  it('cancelReservation deletes the blocks created for the whole-house booking', async () => {
    const { deleteMany, update } = mockTx({ ...booking, status: 'CANCELLED' })

    expect(await cancelReservation('b1')).toEqual({ id: 'b1' })
    expect(update.mock.calls[0][0].data).toEqual({ status: 'CANCELLED' })
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        room: { propertyId: 'prop-1', id: { not: 'house' } },
        date: { gte: booking.checkIn, lt: booking.checkOut },
        reason: 'Entire place booked',
      },
    })
  })

  it('cancelReservation of an individual room releases nothing', async () => {
    const { deleteMany } = mockTx({ ...booking, room: { id: 'r1', type: 'DOUBLE' } })
    await cancelReservation('b1')
    expect(deleteMany).not.toHaveBeenCalled()
  })

  it('updateReservation to CANCELLED also releases the blocks', async () => {
    const { deleteMany } = mockTx({ ...booking, status: 'CANCELLED' })
    await updateReservation('b1', { status: 'CANCELLED' })
    expect(deleteMany).toHaveBeenCalledTimes(1)
  })

  it('updateReservation with a non-cancel status releases nothing', async () => {
    const { deleteMany } = mockTx({ ...booking, status: 'CONFIRMED' })
    await updateReservation('b1', { status: 'CONFIRMED' })
    expect(deleteMany).not.toHaveBeenCalled()
  })

  it('cancelling an already-cancelled booking releases nothing (no double release)', async () => {
    const { deleteMany } = mockTx({ ...booking, status: 'CANCELLED' }, 'CANCELLED')
    await cancelReservation('b1')
    expect(deleteMany).not.toHaveBeenCalled()
  })

  it('updating a cancelled booking without changing status releases nothing', async () => {
    const { deleteMany } = mockTx({ ...booking, status: 'CANCELLED' }, 'CANCELLED')
    await updateReservation('b1', { ownerNotes: 'nota' })
    expect(deleteMany).not.toHaveBeenCalled()
  })
})

// ─── SearchEvent conversion (S30) ─────────────────────────────────────────────

describe('createReservation — SearchEvent conversion', () => {
  const searchEventUpdate = () => (mockDb.searchEvent.updateMany as jest.Mock)

  beforeEach(() => {
    jest.clearAllMocks()
    mockCreateEnv('DOUBLE', {
      booking: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'b1' }),
      },
      roomBlockedDate: { findFirst: jest.fn().mockResolvedValue(null) },
    })
  })

  it('marks the session\'s searches as converted and waits for the write before returning', async () => {
    let written = false
    searchEventUpdate().mockImplementation(async () => {
      await new Promise((r) => setImmediate(r))
      written = true
    })

    const booking = await createReservation({ ...input, sessionId: 's1' })

    expect(booking).toEqual({ id: 'b1' })
    expect(written).toBe(true)
    expect(searchEventUpdate()).toHaveBeenCalledWith({
      where: { sessionId: 's1', convertedToBooking: false, propertyId: 'prop-1' },
      data: { convertedToBooking: true, bookingId: 'b1' },
    })
  })

  it('still returns the booking when the conversion fails, and logs the failure with its scope', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    searchEventUpdate().mockRejectedValue(new Error('db down'))

    await expect(createReservation({ ...input, sessionId: 's1' })).resolves.toEqual({ id: 'b1' })

    expect(errorSpy.mock.calls.map(([line]) => JSON.parse(line as string))).toEqual([
      expect.objectContaining({ scope: 'reservationService searchEvent conversion', message: 'db down' }),
    ])
    errorSpy.mockRestore()
  })

  it('does not touch SearchEvents without a sessionId (preserved)', async () => {
    await createReservation(input)
    expect(searchEventUpdate()).not.toHaveBeenCalled()
  })
})
