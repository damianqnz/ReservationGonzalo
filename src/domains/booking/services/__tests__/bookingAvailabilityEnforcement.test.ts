import { createReservation, createManualBooking } from '../reservationService'
import { calculateTotalPrice } from '@/domains/pricing/services/pricingService'
import { resetTables, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/domains/invoicing/services/invoiceCancellationService', () => ({ syncInvoiceWithBooking: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/domains/pricing/services/pricingService', () => ({
  calculateTotalPrice: jest.fn().mockResolvedValue({ pricePerNight: 100, totalPrice: 400 }),
}))

const day = (s: string) => new Date(`${s}T00:00:00.000Z`)

const property = (overrides: Record<string, unknown> = {}) => ({
  id: 'p1',
  title: 'Casa',
  status: 'ACTIVE',
  hasRooms: true,
  maxGuests: 10,
  minNights: 1,
  maxNights: 30,
  childrenAllowed: true,
  pricePerNight: 100,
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
  status: 'CONFIRMED',
  checkIn: day(checkIn),
  checkOut: day(checkOut),
  ...overrides,
})

function seed(opts: {
  properties?: Record<string, unknown>[]
  rooms?: Record<string, unknown>[]
  bookings?: Record<string, unknown>[]
  blockedDates?: Record<string, unknown>[]
  roomBlockedDates?: Record<string, unknown>[]
}) {
  resetTables({
    property: opts.properties ?? [property()],
    room: opts.rooms ?? [room('r-whole', 'ENTIRE_PLACE', 10), room('r1', 'DOUBLE', 2), room('r2', 'TWIN', 2)],
    booking: opts.bookings ?? [],
    blockedDate: opts.blockedDates ?? [],
    roomBlockedDate: opts.roomBlockedDates ?? [],
  })
}

const guestInput = (overrides: Record<string, unknown> = {}) => ({
  propertyId: 'p1',
  roomId: 'r1',
  guestName: 'Ana',
  guestEmail: 'ana@example.com',
  guestCount: 2,
  checkIn: day('2026-03-10'),
  checkOut: day('2026-03-12'),
  guestCountry: 'PT',
  acceptedTerms: true,
  acceptedPrivacy: true,
  ...overrides,
})

const manualInput = (overrides: Record<string, unknown> = {}) => ({
  propertyId: 'p1',
  roomId: 'r1',
  guestName: 'Rui',
  guestEmail: 'rui@example.com',
  guestCount: 2,
  checkIn: day('2026-03-10'),
  checkOut: day('2026-03-12'),
  pricePerNight: 100,
  cleaningFee: 0,
  securityDeposit: 0,
  paymentStatus: 'UNPAID' as const,
  ...overrides,
})

describe('booking creation enforces the single availability rule (S4)', () => {
  describe('hasRooms requires roomId', () => {
    it('rejects a guest reservation without roomId and stores nothing', async () => {
      seed({})
      await expect(createReservation(guestInput({ roomId: undefined }))).rejects.toThrow(
        'A room must be selected for this property.',
      )
      expect(tables.booking).toHaveLength(0)
    })

    it('rejects a manual booking without roomId and stores nothing', async () => {
      seed({})
      await expect(createManualBooking(manualInput({ roomId: undefined }))).rejects.toThrow(
        'É necessário selecionar um quarto.',
      )
      expect(tables.booking).toHaveLength(0)
    })

    it('still accepts a nested property without rooms and no roomId (preserved)', async () => {
      seed({ properties: [property({ hasRooms: false, maxGuests: 4 })], rooms: [] })
      await createReservation(guestInput({ roomId: undefined, propertyId: 'p1' }))
      await createManualBooking(manualInput({ roomId: undefined, propertyId: 'p1' }))
      expect(tables.booking).toHaveLength(2)
    })
  })

  describe('capacity and stay rules apply to guest and manual creation', () => {
    const run = (kind: string, overrides: Record<string, unknown>) =>
      kind === 'guest'
        ? createReservation(guestInput(overrides))
        : createManualBooking(manualInput(overrides))

    it.each([['guest'], ['manual']])('rejects %s creation above the selected room maxGuests', async (kind) => {
      seed({})
      await expect(run(kind, { guestCount: 3 })).rejects.toThrow(/máximo de 2 hóspede|maximum of 2 guest/)
      expect(tables.booking).toHaveLength(0)
    })

    it.each([['guest'], ['manual']])('rejects %s creation below minNights and above maxNights', async (kind) => {
      seed({ properties: [property({ minNights: 2, maxNights: 3 })] })
      await expect(
        run(kind, { checkIn: day('2026-03-10'), checkOut: day('2026-03-11') }),
      ).rejects.toThrow(/mínima|Minimum/)
      await expect(
        run(kind, { checkIn: day('2026-03-10'), checkOut: day('2026-03-14') }),
      ).rejects.toThrow(/máxima|Maximum/)
      expect(tables.booking).toHaveLength(0)
    })
  })

  describe('S2 conflict sources inside the advisory-lock transaction', () => {
    it('a property-level BlockedDate rejects guest and manual room creation', async () => {
      seed({ blockedDates: [{ id: 'bd1', propertyId: 'p1', date: day('2026-03-11'), reason: 'Sync: Airbnb' }] })
      await expect(createReservation(guestInput())).rejects.toThrow(
        'The selected option is not available for these dates',
      )
      await expect(createManualBooking(manualInput())).rejects.toThrow(
        'Não há disponibilidade para as datas selecionadas.',
      )
      expect(tables.booking).toHaveLength(0)
    })

    it('a whole-house booking rejects a sibling room creation', async () => {
      seed({ bookings: [booking('b1', 'r-whole', '2026-03-10', '2026-03-14')] })
      const before = tables.booking.length
      await expect(createReservation(guestInput())).rejects.toThrow(/not available/)
      expect(tables.booking).toHaveLength(before)
    })

    it('a sibling room booking rejects whole-house creation', async () => {
      seed({ bookings: [booking('b1', 'r1', '2026-03-10', '2026-03-14')] })
      const before = tables.booking.length
      await expect(createReservation(guestInput({ roomId: 'r-whole' }))).rejects.toThrow(/not available/)
      expect(tables.booking).toHaveLength(before)
    })

    it('a duplicate room block row rejects creation without a 500-shaped failure', async () => {
      seed({
        roomBlockedDates: [
          { id: 'rbd1', roomId: 'r1', date: day('2026-03-11') },
          { id: 'rbd2', roomId: 'r1', date: day('2026-03-11') },
        ],
      })
      await expect(createReservation(guestInput())).rejects.toThrow(/not available/)
      expect(tables.booking).toHaveLength(0)
    })

    it('an expired PENDING hold still blocks creation (a late PaymentIntent can still confirm)', async () => {
      seed({
        bookings: [
          booking('b1', 'r1', '2026-03-10', '2026-03-14', {
            status: 'PENDING',
            expiresAt: day('2020-01-01'),
          }),
        ],
      })
      const before = tables.booking.length
      await expect(createReservation(guestInput())).rejects.toThrow(/not available/)
      expect(tables.booking).toHaveLength(before)
    })

    it('adjacent dates are accepted and store the booking; whole-house creation block rows are deduped/skipped safely', async () => {
      seed({
        bookings: [booking('b1', 'r1', '2026-03-08', '2026-03-10')],
      })
      await createReservation(guestInput({ roomId: 'r-whole' }))
      expect(tables.booking).toHaveLength(2)
    })

    it('a PENDING booking still blocks (active statuses unchanged)', async () => {
      seed({ bookings: [booking('b1', 'r1', '2026-03-10', '2026-03-14', { status: 'PENDING' })] })
      const before = tables.booking.length
      await expect(createManualBooking(manualInput())).rejects.toThrow(/disponibilidade/)
      expect(tables.booking).toHaveLength(before)
    })
  })

  describe('children rule and guest breakdown (S5)', () => {
    const run = (kind: string, overrides: Record<string, unknown>) =>
      kind === 'guest'
        ? createReservation(guestInput(overrides))
        : createManualBooking(manualInput(overrides))

    it.each([['guest'], ['manual']])('rejects %s creation with children when childrenAllowed=false and stores nothing', async (kind) => {
      seed({ properties: [property({ childrenAllowed: false })] })
      await expect(run(kind, { adults: 1, children: 1, guestCount: 2 })).rejects.toThrow(
        /does not accept children|não aceita crianças/,
      )
      expect(tables.booking).toHaveLength(0)
    })

    it.each([['guest'], ['manual']])('rejects %s creation when guestCount differs from adults + children and stores nothing', async (kind) => {
      seed({})
      await expect(run(kind, { adults: 2, children: 1, guestCount: 2 })).rejects.toThrow(
        /guestCount must equal adults \+ children|total de hóspedes deve ser igual/i,
      )
      expect(tables.booking).toHaveLength(0)
    })

    it('stores adults, children and guestCount as the total, keeping the price independent of age', async () => {
      seed({})
      await createReservation(guestInput({ adults: 1, children: 1, guestCount: 2 }))
      const stored = tables.booking[0]
      expect(stored.adults).toBe(1)
      expect(stored.children).toBe(1)
      expect(stored.guestCount).toBe(2)
      expect(stored.totalPrice).toBe(400)
      expect(calculateTotalPrice).toHaveBeenCalledWith(
        'p1',
        'r1',
        day('2026-03-10'),
        day('2026-03-12'),
      )
    })

    it('stores the manual booking breakdown too', async () => {
      seed({})
      await createManualBooking(
        manualInput({ roomId: 'r-whole', adults: 2, children: 1, guestCount: 3 }),
      )
      expect(tables.booking[0]).toMatchObject({ adults: 2, children: 1, guestCount: 3 })
    })

    it('keeps legacy payloads without a breakdown working (all adults, children 0)', async () => {
      seed({})
      await createReservation(guestInput({ guestCount: 2 }))
      expect(tables.booking[0]).toMatchObject({ guestCount: 2, children: 0 })
      expect(tables.booking[0].adults ?? null).toBeNull()
    })
  })
})
