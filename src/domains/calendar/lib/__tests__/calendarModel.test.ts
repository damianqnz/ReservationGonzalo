import {
  blockOrigin, blockRuns, dayAgenda, findConflicts, hiddenOn, stayItems, swipeStep, weekSegments,
} from '../calendarModel'
import type { CalendarBlockedDate, CalendarBooking } from '../../types'

const t = (key: string) => key

export const booking = (id: string, checkIn: string, checkOut: string, extra: Partial<CalendarBooking> = {}): CalendarBooking => ({
  id, confirmationCode: id, guestName: id, guestEmail: `${id}@x.pt`, guestPhone: null, guestCount: 2,
  checkIn, checkOut, nights: 1, totalPrice: 100, status: 'CONFIRMED', propertyId: 'p1', propertyTitle: 'Casa',
  roomId: null, roomName: null, ...extra,
})
const block = (date: string, extra: Partial<CalendarBlockedDate> = {}): CalendarBlockedDate => ({
  id: `b-${date}-${extra.roomId ?? 'p'}`, date, reason: 'Sync: Airbnb', type: extra.roomId ? 'room' : 'property',
  propertyId: 'p1', roomId: null, roomName: null, ...extra,
})

describe('block origin', () => {
  it('names the platforms of an imported block and the host block of the same night', () => {
    expect(blockOrigin('Sync: Airbnb + Booking', t)).toBe('Airbnb + Booking')
    expect(blockOrigin('Sync: Airbnb\nmaintenance', t)).toBe('Airbnb · manual: reasons.maintenance')
    expect(blockOrigin('Sync: Airbnb\n', t)).toBe('Airbnb · manual')
  })

  it('calls every other block manual, with its reason when there is one', () => {
    expect(blockOrigin(null, t)).toBe('manual')
    expect(blockOrigin('owner_use', t)).toBe('manual: reasons.owner_use')
    expect(blockOrigin('other:Painting', t)).toBe('manual: reasons.other: Painting')
  })
})

describe('continuous stays', () => {
  it('joins consecutive nights of the same block and keeps different rooms or origins apart', () => {
    const runs = blockRuns([
      block('2027-03-11'), block('2027-03-10'), block('2027-03-13'),
      block('2027-03-12', { reason: 'Sync: Booking' }),
      block('2027-03-10', { roomId: 'r1', roomName: 'Blue' }),
    ])
    expect(runs.map((r) => [r.start, r.end, r.roomName])).toEqual([
      ['2027-03-10', '2027-03-12', null],
      ['2027-03-10', '2027-03-11', 'Blue'],
      ['2027-03-12', '2027-03-13', null],
      ['2027-03-13', '2027-03-14', null],
    ])
  })

  it('draws from the middle of the arrival day to the middle of the departure day, sharing a lane on turnover', () => {
    const items = stayItems(
      [booking('ana', '2027-03-08', '2027-03-10'), booking('bo', '2027-03-10', '2027-03-12', { status: 'PENDING' })],
      [], t,
    )
    const [ana, bo] = weekSegments(items, '2027-03-08')
    expect(ana).toMatchObject({ colStart: 2, colEnd: 6, lane: 0, kind: 'confirmed' })
    expect(bo).toMatchObject({ colStart: 6, colEnd: 10, lane: 0, kind: 'pending' })
  })

  it('continues a long stay through weeks and months and leaves cancelled ones out', () => {
    const items = stayItems(
      [booking('long', '2027-02-25', '2027-04-02'), booking('gone', '2027-03-09', '2027-03-11', { status: 'CANCELLED' })],
      [], t,
    )
    const week = weekSegments(items, '2027-03-08')
    expect(week).toHaveLength(1)
    expect(week[0]).toMatchObject({ colStart: 1, colEnd: 15, continuesBefore: true, continuesAfter: true })
    expect(weekSegments(items, '2027-03-29')[0]).toMatchObject({ colStart: 1, colEnd: 10, continuesAfter: false })
  })

  it('counts what does not fit in the visible lanes of a day', () => {
    const items = stayItems(
      ['a', 'b', 'c', 'd'].map((id) => booking(id, '2027-03-09', '2027-03-11', { roomId: id, roomName: id })), [], t,
    )
    const week = weekSegments(items, '2027-03-08')
    expect(week.map((s) => s.lane)).toEqual([0, 1, 2, 3])
    expect([0, 1, 3, 4].map((day) => hiddenOn(week, day, 2))).toEqual([0, 2, 2, 0])
  })
})

describe('day agenda', () => {
  const bookings = [
    booking('leaves', '2027-03-08', '2027-03-10'),
    booking('arrives', '2027-03-10', '2027-03-12'),
    booking('stays', '2027-03-09', '2027-03-11', { roomId: 'r1' }),
    booking('gone', '2027-03-10', '2027-03-11', { status: 'CANCELLED' }),
    booking('later', '2027-03-20', '2027-03-22'),
  ]

  it('separates arrivals, departures and stays, with the blocks of that night', () => {
    const agenda = dayAgenda('2027-03-10', bookings, [block('2027-03-10'), block('2027-03-11')])
    expect(agenda.arrivals.map((b) => b.id)).toEqual(['arrives'])
    expect(agenda.departures.map((b) => b.id)).toEqual(['leaves'])
    expect(agenda.staying.map((b) => b.id)).toEqual(['stays'])
    expect(agenda.blocks.map((b) => b.id)).toEqual(['b-2027-03-10-p'])
  })

  it('leaves the checkout day free and points at the next arrival', () => {
    const agenda = dayAgenda('2027-03-12', bookings, [])
    expect(agenda.departures.map((b) => b.id)).toEqual(['arrives'])
    expect(agenda.arrivals).toEqual([])
    expect(agenda.staying).toEqual([])
    expect(agenda.nextArrival?.id).toBe('later')
  })
})

describe('block conflicts', () => {
  const room = (id: string, type = 'DOUBLE') => ({ id, name: id, propertyId: 'p1', type, status: 'ACTIVE' })
  const rooms = [room('whole', 'ENTIRE_PLACE'), room('r1'), room('r2')]
  const bookings = [
    booking('house', '2027-03-10', '2027-03-12'),
    booking('entire', '2027-03-12', '2027-03-13', { roomId: 'whole' }),
    booking('blue', '2027-03-14', '2027-03-16', { roomId: 'r1' }),
    booking('gone', '2027-03-10', '2027-03-20', { status: 'CANCELLED' }),
    booking('elsewhere', '2027-03-10', '2027-03-20', { propertyId: 'p2' }),
  ]
  const blocked = [
    block('2027-03-18'), block('2027-03-19', { roomId: 'r2' }), block('2027-03-20', { roomId: 'whole' }),
  ]
  const find = (from: string, to: string, roomId = '') =>
    findConflicts({ from, to, propertyId: 'p1', roomId }, bookings, blocked, rooms)

  it('lists the stays and already blocked nights inside the range (last night included)', () => {
    const found = find('2027-03-11', '2027-03-19')
    expect(found.bookings.map((b) => b.id)).toEqual(['house', 'entire', 'blue'])
    expect(found.blockedDays).toEqual(['2027-03-18', '2027-03-19'])
  })

  it('does not count a checkout day as a conflict', () => {
    expect(find('2027-03-13', '2027-03-13').bookings).toEqual([])
  })

  it('warns a room about the whole-house stays and blocks, not about its siblings', () => {
    const found = find('2027-03-10', '2027-03-20', 'r2')
    expect(found.bookings.map((b) => b.id)).toEqual(['house', 'entire'])
    expect(found.blockedDays).toEqual(['2027-03-18', '2027-03-19', '2027-03-20'])
    expect(find('2027-03-19', '2027-03-19', 'r1').blockedDays).toEqual([])
  })

  it('warns the whole house about any room', () => {
    const found = find('2027-03-14', '2027-03-19', 'whole')
    expect(found.bookings.map((b) => b.id)).toEqual(['blue'])
    expect(found.blockedDays).toEqual(['2027-03-18', '2027-03-19'])
  })
})

describe('month swipe', () => {
  it('only reacts to a clearly horizontal gesture', () => {
    expect(swipeStep(-90, 10)).toBe(1)
    expect(swipeStep(90, -10)).toBe(-1)
    expect(swipeStep(40, 0)).toBe(0)
    expect(swipeStep(90, 60)).toBe(0)
  })
})
