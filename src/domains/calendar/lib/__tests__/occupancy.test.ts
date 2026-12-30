import { RoomStatus, RoomType } from '@/generated/prisma/client'
import { getOfferableUnits } from '@/domains/booking/services/availabilityService'
import { db, resetTables } from '@/shared/lib/__tests__/helpers/fakeDb'
import { freeUnits, nightOccupancy } from '../occupancy'
import type { CalendarBlockedDate, CalendarBooking, CalendarRoom } from '../../types'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))

const NIGHT = '2027-03-10'
const room = (id: string, type = 'DOUBLE', status = 'ACTIVE', propertyId = 'p1'): CalendarRoom =>
  ({ id, name: id, propertyId, type, status })
const booking = (roomId: string | null, status = 'CONFIRMED', propertyId = 'p1'): CalendarBooking => ({
  id: `bk-${roomId}-${status}`, confirmationCode: 'c', guestName: 'g', guestEmail: 'g@x.pt', guestPhone: null, guestCount: 1,
  checkIn: NIGHT, checkOut: '2027-03-11', nights: 1, totalPrice: 1, status, propertyId, propertyTitle: 'Casa', roomId, roomName: null,
})
const block = (roomId: string | null, propertyId = 'p1'): CalendarBlockedDate => ({
  id: `bl-${roomId}`, date: NIGHT, reason: 'Sync: Airbnb', type: roomId ? 'room' : 'property', propertyId, roomId,
})

type Event = { booking: CalendarBooking } | { block: CalendarBlockedDate }
const events = (roomIds: string[]): Event[] => [
  { block: block(null) },
  { booking: booking(null) },
  { booking: booking(null, 'CANCELLED') },
  ...roomIds.flatMap((id): Event[] => [{ block: block(id) }, { booking: booking(id) }, { booking: booking(id, 'PENDING') }]),
]

// The calendar must answer exactly what a guest can book
describe.each([
  ['with a whole-house room', true, [room('whole', RoomType.ENTIRE_PLACE), room('a'), room('b'), room('off', 'DOUBLE', RoomStatus.INACTIVE)]],
  ['with an inactive whole-house room', true, [room('whole', RoomType.ENTIRE_PLACE, RoomStatus.MAINTENANCE), room('a'), room('b')]],
  ['with individual rooms only', true, [room('a'), room('b')]],
  ['without rooms', false, [] as CalendarRoom[]],
])('agreement with the booking rule, %s', (_name, hasRooms, rooms) => {
  const property = { id: 'p1', title: 'Casa', hasRooms }
  const all = events(rooms.map((r) => r.id))
  const scenarios = [[], ...all.map((e) => [e]), ...all.flatMap((e, i) => all.slice(i + 1).map((f) => [e, f]))]

  it(`matches getOfferableUnits in ${scenarios.length} combinations`, async () => {
    const mismatches: string[] = []
    for (const scenario of scenarios) {
      const bookings = scenario.flatMap((e) => ('booking' in e ? [e.booking] : []))
      const blocked = scenario.flatMap((e) => ('block' in e ? [e.block] : []))
      const day = new Date(`${NIGHT}T00:00:00Z`)
      const next = new Date('2027-03-11T00:00:00Z')
      resetTables({
        property: [{ ...property, status: 'ACTIVE', maxGuests: 4, minNights: 1, maxNights: 30, childrenAllowed: true }],
        room: rooms.map((r) => ({ ...r, maxGuests: 2 })),
        booking: bookings.map((b) => ({ ...b, checkIn: day, checkOut: next })),
        blockedDate: blocked.filter((b) => !b.roomId).map((b) => ({ ...b, date: day })),
        roomBlockedDate: blocked.filter((b) => b.roomId).map((b) => ({ ...b, date: day })),
      })
      const guest = (await getOfferableUnits(db as never, 'p1', day, next)).map((u) => u.id).sort()
      const host = freeUnits(NIGHT, property, rooms, bookings, blocked).map((u) => u?.id ?? null).sort()
      if (JSON.stringify(guest) !== JSON.stringify(host)) {
        mismatches.push(`${JSON.stringify(scenario)} guest=${guest} host=${host}`)
      }
    }
    expect(mismatches).toEqual([])
  })
})

describe('night occupancy', () => {
  const casa = { id: 'p1', title: 'Casa', hasRooms: true }
  const flat = { id: 'p2', title: 'Flat', hasRooms: false }
  const rooms = [room('whole', 'ENTIRE_PLACE'), room('a'), room('b')]
  const of = (bookings: CalendarBooking[], blocked: CalendarBlockedDate[], roomId = '', properties = [casa]) =>
    nightOccupancy(NIGHT, { properties, rooms, roomId }, bookings, blocked)

  it('is fully occupied when the whole house is taken', () => {
    expect(of([], [block('whole')])).toEqual({ state: 'full', free: [] })
    expect(of([booking('whole')], [])).toEqual({ state: 'full', free: [] })
  })

  it('is partly occupied when one room is taken, naming what is left', () => {
    expect(of([], [block('a')])).toEqual({ state: 'partial', free: ['b'] })
  })

  it('answers for the selected room only', () => {
    expect(of([booking('b')], [], 'a')).toEqual({ state: 'free', free: ['a'] })
    expect(of([booking('b')], [], 'whole')).toEqual({ state: 'full', free: [] })
  })

  it('names free properties, and free rooms of a partly taken one, across properties', () => {
    expect(of([booking('a')], [], '', [casa, flat])).toEqual({ state: 'partial', free: ['Casa: b', 'Flat'] })
    expect(of([booking(null, 'CONFIRMED', 'p2')], [], '', [casa, flat])).toEqual({ state: 'partial', free: ['Casa'] })
    expect(of([], [], '', [casa, flat])).toMatchObject({ state: 'free' })
  })

  it('has its own state when there is nothing to book', () => {
    const closed = rooms.map((r) => ({ ...r, status: 'INACTIVE' }))
    expect(nightOccupancy(NIGHT, { properties: [casa], rooms: closed, roomId: '' }, [], [])).toEqual({ state: 'none', free: [] })
  })

  it('leaves the checkout day free', () => {
    expect(nightOccupancy('2027-03-11', { properties: [casa], rooms, roomId: '' }, [booking('whole')], []).state).toBe('free')
  })
})
