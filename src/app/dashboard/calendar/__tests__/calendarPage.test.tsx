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

  it('gives an owner nothing from another owner property or room in the URL', async () => {
    const props = await load({ propertyId: 'p2', roomId: 'x' })
    expect(props).toMatchObject({ bookings: [], blockedDates: [], rooms: [] })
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
