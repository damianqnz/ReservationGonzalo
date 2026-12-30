import type { ReactElement } from 'react'
import CalendarPage from '../page'
import { auth } from '@/shared/lib/auth'
import { db, resetTables, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('next/navigation', () => ({ redirect: jest.fn() }))
jest.mock('@/domains/calendar/components/CalendarClient', () => ({ __esModule: true, default: () => null }))

const date = new Date('2027-03-10T00:00:00Z')
const room = (id: string, propertyId: string, name: string, type = 'DOUBLE') => ({ id, propertyId, name, type, status: 'ACTIVE' })
const roomBlock = (roomId: string) => ({ id: `b-${roomId}`, roomId, date, reason: 'Sync: Airbnb' })

beforeEach(() => {
  ;(auth as jest.Mock).mockResolvedValue({ user: { id: 'o1', role: 'OWNER' } })
  resetTables({
    property: [
      { id: 'p1', ownerId: 'o1', title: 'Mine', hasRooms: true },
      { id: 'p2', ownerId: 'o2', title: 'Theirs', hasRooms: true },
    ],
    room: [room('r1', 'p1', 'Blue'), room('r2', 'p1', 'Green'), room('w', 'p1', 'Whole', 'ENTIRE_PLACE'), room('x', 'p2', 'Other')],
    roomBlockedDate: ['r1', 'r2', 'w', 'x'].map(roomBlock),
    booking: [
      {
        id: 'secret', propertyId: 'p2', roomId: null, status: 'CONFIRMED', guestName: 'Not yours', property: null,
        checkIn: date, checkOut: new Date('2027-03-12T00:00:00Z'),
      },
    ],
  })
})

type Props = { blockedDates: { roomId: string | null; roomName: string | null }[]; bookings: unknown[]; rooms: unknown[] }
const load = async (searchParams: { propertyId?: string; roomId?: string }) =>
  ((await CalendarPage({ searchParams: Promise.resolve({ month: '2027-03', ...searchParams }) })) as ReactElement<Props>).props
const names = (props: Props) => props.blockedDates.map((b) => b.roomName).sort()

describe('host calendar data', () => {
  it('shows every room block, named, in the all-rooms view', async () => {
    expect(names(await load({ propertyId: 'p1' }))).toEqual(['Blue', 'Green', 'Whole'])
  })

  it('adds whole-apartment blocks to a selected room and leaves sibling rooms out', async () => {
    expect(names(await load({ propertyId: 'p1', roomId: 'r1' }))).toEqual(['Blue', 'Whole'])
  })

  it('shows every room block when the whole-apartment room is selected', async () => {
    expect(names(await load({ propertyId: 'p1', roomId: 'w' }))).toEqual(['Blue', 'Green', 'Whole'])
  })

  it('ignores another owner property or room in the URL and leaks nothing of them', async () => {
    const props = await load({ propertyId: 'p2', roomId: 'x' })
    expect(props).toMatchObject({ propertyIdFilter: '', roomIdFilter: '', bookings: [] })
    expect(names(props)).toEqual(['Blue', 'Green', 'Whole'])
    expect(props.rooms).toEqual([expect.objectContaining({ id: 'r1' }), expect.objectContaining({ id: 'r2' }), expect.objectContaining({ id: 'w' })])
  })
})

describe('host calendar booking total', () => {
  it.each([
    [30, 70],
    [null, 100],
    [150, 0],
  ])('with a stored discount of %s shows %s of a 100 total', async (discountAmount, total) => {
    tables.booking.push({
      id: 'mine', propertyId: 'p1', roomId: null, status: 'CONFIRMED', property: { title: 'Mine' }, room: null,
      checkIn: date, checkOut: new Date('2027-03-12T00:00:00Z'), totalPrice: 100, discountAmount,
    })
    const props = await load({ propertyId: 'p1' })
    expect(props.bookings).toEqual([expect.objectContaining({ id: 'mine', totalPrice: total })])
    // the fake returns full rows, so the projection is checked separately
    expect((db.booking.findMany as jest.Mock).mock.calls.at(-1)![0].select).toHaveProperty('discountAmount', true)
  })
})

describe('host calendar days', () => {
  const stay = (id: string, checkIn: string, checkOut: string) => ({
    id, propertyId: 'p1', roomId: null, status: 'CONFIRMED', property: { title: 'Mine' }, room: null,
    checkIn: new Date(`${checkIn}T00:00:00Z`), checkOut: new Date(`${checkOut}T00:00:00Z`), totalPrice: 1,
  })
  type Days = { initialMonth: string; today: string; bookings: { id: string; checkIn: string; checkOut: string }[]; blockedDates: { date: string }[]; rooms: { id: string; propertyId: string }[] }
  const page = async (month?: string) =>
    ((await CalendarPage({ searchParams: Promise.resolve({ month, propertyId: 'p1' }) })) as ReactElement<Days>).props

  it('keeps stored days as they are, in any server time zone', async () => {
    tables.booking.push(stay('mine', '2027-03-27', '2027-03-29'))
    const props = await page('2027-03')
    expect(props.initialMonth).toBe('2027-03')
    expect(props.bookings[0]).toMatchObject({ checkIn: '2027-03-27', checkOut: '2027-03-29' })
    expect(props.blockedDates[0].date).toBe('2027-03-10')
  })

  it('covers the six weeks of the grid, departures of the first day included', async () => {
    // August 2027 starts on Sunday: the grid runs from 26 July to 5 September
    tables.booking.push(stay('out', '2027-07-20', '2027-07-26'), stay('in', '2027-09-05', '2027-09-08'), stay('after', '2027-09-06', '2027-09-08'), stay('before', '2027-07-20', '2027-07-25'))
    expect((await page('2027-08')).bookings.map((b) => b.id).sort()).toEqual(['in', 'out'])
  })

  it('takes the current month and day from Lisbon', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-06-30T23:30:00Z'))
    const props = await page()
    jest.useRealTimers()
    expect(props).toMatchObject({ initialMonth: '2027-07', today: '2027-07-01' })
  })

  it('gives the rooms of the owner properties only, for the filter and the block form', async () => {
    const props = ((await CalendarPage({ searchParams: Promise.resolve({ month: '2027-03' }) })) as ReactElement<Days>).props
    expect(props.rooms.map((r) => r.id).sort()).toEqual(['r1', 'r2', 'w'])
  })
})

describe('host calendar room filter', () => {
  const stay = (id: string, roomId: string | null) => ({
    id, propertyId: 'p1', roomId, status: 'CONFIRMED', property: { title: 'Mine' }, room: null,
    checkIn: date, checkOut: new Date('2027-03-12T00:00:00Z'), totalPrice: 1,
  })
  type Filtered = {
    propertyIdFilter: string; roomIdFilter: string; bookings: { id: string }[]
    rooms: { id: string; type: string; status: string }[]
  }
  const page = async (params: Record<string, string | string[]>) =>
    ((await CalendarPage({ searchParams: Promise.resolve({ month: '2027-03', ...params } as never) })) as ReactElement<Filtered>).props
  beforeEach(() => {
    tables.booking.push(stay('house', null), stay('entire', 'w'), stay('blue', 'r1'), stay('green', 'r2'))
    tables.room.push({ ...room('off', 'p1', 'Shut'), status: 'INACTIVE' })
  })
  const ids = (props: Filtered) => props.bookings.map((b) => b.id).sort()

  it('keeps the whole-house stays that occupy the selected room', async () => {
    expect(ids(await page({ propertyId: 'p1', roomId: 'r1' }))).toEqual(['blue', 'entire', 'house'])
    expect(ids(await page({ propertyId: 'p1', roomId: 'w' }))).toEqual(['blue', 'entire', 'green', 'house'])
  })

  it('loads the type and status of every room, inactive ones included', async () => {
    const rooms = (await page({ propertyId: 'p1' })).rooms
    expect(rooms.find((r) => r.id === 'off')).toMatchObject({ status: 'INACTIVE' })
    expect(rooms.find((r) => r.id === 'w')).toMatchObject({ type: 'ENTIRE_PLACE' })
  })

  it('takes the property from a roomId that comes alone', async () => {
    expect(await page({ roomId: 'r1' })).toMatchObject({ propertyIdFilter: 'p1', roomIdFilter: 'r1' })
  })

  it('reads the first of a repeated parameter', async () => {
    expect(await page({ propertyId: ['p1', 'p2'], roomId: ['r1', 'r2'], month: ['2027-03', 'x'] }))
      .toMatchObject({ propertyIdFilter: 'p1', roomIdFilter: 'r1', initialMonth: '2027-03' })
  })

  it.each([['nope'], ['p2'], ['\u0000']])('ignores the propertyId %j that is not one of the owner properties', async (propertyId) => {
    const props = await page({ propertyId })
    expect(props).toMatchObject({ propertyIdFilter: '', roomIdFilter: '' })
    expect(ids(props)).toEqual(['blue', 'entire', 'green', 'house'])
  })

  it.each([['nope'], ['x'], ['\u0000'], ['off']])('drops the roomId %j that is not one of the owner active rooms', async (roomId) => {
    const props = await page({ roomId })
    expect(props).toMatchObject({ propertyIdFilter: '', roomIdFilter: '' })
    expect(ids(props)).toEqual(['blue', 'entire', 'green', 'house'])
  })
})
