import { updateReservation, ReservationRuleError } from '../reservationService'
import { resetTables, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/domains/invoicing/services/invoiceCancellationService', () => ({ syncInvoiceWithBooking: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const day = (s: string) => new Date(`${s}T00:00:00.000Z`)

const property = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  ownerId: 'o1',
  title: 'Casa',
  slug: 'casa',
  status: 'ACTIVE',
  hasRooms: true,
  maxGuests: 10,
  minNights: 1,
  maxNights: 30,
  cleaningFee: 0,
  securityDeposit: 0,
  currency: 'EUR',
  ...overrides,
})

const room = (id: string, type: string, maxGuests: number) => ({
  id,
  propertyId: 'p1',
  name: id,
  type,
  status: 'ACTIVE',
  maxGuests,
  pricePerNight: 100,
})

const booking = (
  id: string,
  roomId: string | null,
  checkIn: string,
  checkOut: string,
  overrides: Record<string, unknown> = {},
) => ({
  id,
  propertyId: 'p1',
  roomId,
  status: 'CANCELLED',
  guestCount: 2,
  checkIn: day(checkIn),
  checkOut: day(checkOut),
  ...overrides,
})

function seed(opts: {
  bookings?: Record<string, unknown>[]
  blockedDates?: Record<string, unknown>[]
  roomBlockedDates?: Record<string, unknown>[]
}) {
  resetTables({
    property: [property()],
    room: [room('r-whole', 'ENTIRE_PLACE', 10), room('r1', 'DOUBLE', 2), room('r2', 'TWIN', 2)],
    booking: opts.bookings ?? [],
    blockedDate: opts.blockedDates ?? [],
    roomBlockedDate: opts.roomBlockedDates ?? [],
  })
}

async function expectRuleError(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(ReservationRuleError)
  const ruleError = error as ReservationRuleError
  expect(ruleError.status).toBe(409)
  return ruleError
}

describe('updateReservation reactivation enforces the single availability rule (S2/S4)', () => {
  it('rejects reactivating a cancelled whole-house booking over an active sibling room booking, leaving it CANCELLED', async () => {
    seed({
      bookings: [
        booking('b-cancelled', 'r-whole', '2026-03-10', '2026-03-14'),
        booking('b-active', 'r1', '2026-03-10', '2026-03-14', { status: 'CONFIRMED' }),
      ],
    })

    const error = await expectRuleError(updateReservation('b-cancelled', { status: 'CONFIRMED' }))

    expect(error.code).toBe('UNAVAILABLE')
    expect(error.message).toBe('The selected option is not available for these dates')
    expect(tables.booking.find((b) => b.id === 'b-cancelled')?.status).toBe('CANCELLED')
    expect(tables.roomBlockedDate).toHaveLength(0)
  })

  it('rejects reactivating a cancelled room booking when the whole house is actively booked', async () => {
    seed({
      bookings: [
        booking('b-cancelled', 'r1', '2026-03-10', '2026-03-14'),
        booking('b-active', 'r-whole', '2026-03-10', '2026-03-14', { status: 'CONFIRMED' }),
      ],
    })

    const error = await expectRuleError(updateReservation('b-cancelled', { status: 'CONFIRMED' }))

    expect(error.code).toBe('UNAVAILABLE')
    expect(tables.booking.find((b) => b.id === 'b-cancelled')?.status).toBe('CANCELLED')
  })

  it('rejects reactivation when a property-level BlockedDate covers the stay, leaving it CANCELLED', async () => {
    seed({
      bookings: [booking('b-cancelled', 'r1', '2026-03-10', '2026-03-14')],
      blockedDates: [{ id: 'bd1', propertyId: 'p1', date: day('2026-03-11'), reason: 'Sync' }],
    })

    const error = await expectRuleError(updateReservation('b-cancelled', { status: 'CONFIRMED' }))

    expect(error.code).toBe('UNAVAILABLE')
    expect(tables.booking.find((b) => b.id === 'b-cancelled')?.status).toBe('CANCELLED')
  })

  it('allows a free whole-house reactivation and restores the sibling room blocks like creation', async () => {
    seed({
      bookings: [booking('b-cancelled', 'r-whole', '2026-03-10', '2026-03-14')],
    })

    const result = await updateReservation('b-cancelled', { status: 'CONFIRMED' })

    expect(result.status).toBe('CONFIRMED')
    expect(tables.booking.find((b) => b.id === 'b-cancelled')?.status).toBe('CONFIRMED')
    expect(tables.roomBlockedDate).toHaveLength(8) // r1 + r2 x 4 nights, excluding the whole house
    expect(new Set(tables.roomBlockedDate.map((b) => b.roomId))).toEqual(new Set(['r1', 'r2']))
    expect(new Set(tables.roomBlockedDate.map((b) => (b.date as Date).toISOString()))).toEqual(
      new Set([
        '2026-03-10T00:00:00.000Z',
        '2026-03-11T00:00:00.000Z',
        '2026-03-12T00:00:00.000Z',
        '2026-03-13T00:00:00.000Z',
      ]),
    )
    expect(tables.roomBlockedDate.every((b) => b.reason === 'Entire place booked')).toBe(true)
  })

  it('allows a free room reactivation without creating sibling blocks (consistent with creation)', async () => {
    seed({
      bookings: [booking('b-cancelled', 'r1', '2026-03-10', '2026-03-14')],
    })

    const result = await updateReservation('b-cancelled', { status: 'CONFIRMED' })

    expect(result.status).toBe('CONFIRMED')
    expect(tables.roomBlockedDate).toHaveLength(0)
  })

  it('keeps an active-to-active status change working (PENDING -> CONFIRMED is not blocked by itself)', async () => {
    seed({
      bookings: [booking('b-pending', 'r1', '2026-03-10', '2026-03-14', { status: 'PENDING' })],
    })

    const result = await updateReservation('b-pending', { status: 'CONFIRMED' })

    expect(result.status).toBe('CONFIRMED')
    expect(tables.booking.find((b) => b.id === 'b-pending')?.status).toBe('CONFIRMED')
  })

  it('updating notes on a cancelled booking does not reactivate it or create blocks (preserved)', async () => {
    seed({
      bookings: [booking('b-cancelled', 'r-whole', '2026-03-10', '2026-03-14')],
    })

    const result = await updateReservation('b-cancelled', { ownerNotes: 'nota' })

    expect(result.status).toBe('CANCELLED')
    expect(tables.roomBlockedDate).toHaveLength(0)
  })
})

describe('updateReservation back to PENDING (S7)', () => {
  it('a host decision is not an online hold: the old deadline is cleared so the sweep leaves it', async () => {
    seed({ bookings: [booking('b-cancelled', 'r1', '2026-03-10', '2026-03-12', { expiresAt: day('2020-01-01') })] })

    await updateReservation('b-cancelled', { status: 'PENDING' })

    expect(tables.booking[0]).toMatchObject({ status: 'PENDING', expiresAt: null })
  })
})
