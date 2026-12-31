import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { PATCH } from '../route'
import { resetTables, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/domains/invoicing/services/invoiceCancellationService', () => ({ syncInvoiceWithBooking: jest.fn() }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const owner = { id: 'o1', role: 'OWNER', email: 'o1@x.com' }
const day = (s: string) => new Date(`${s}T00:00:00.000Z`)
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const patch = (id: string, body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/reservations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
    ctx(id),
  )

function seedCancelledWholeHouse(conflict: boolean) {
  resetTables({
    property: [
      {
        id: 'p1',
        ownerId: 'o1',
        slug: 'casa',
        title: 'Casa',
        status: 'ACTIVE',
        hasRooms: true,
        maxGuests: 10,
        minNights: 1,
        maxNights: 30,
      },
    ],
    room: [
      { id: 'r-whole', propertyId: 'p1', name: 'Casa inteira', type: 'ENTIRE_PLACE', status: 'ACTIVE', maxGuests: 10 },
      { id: 'r1', propertyId: 'p1', name: 'Quarto 1', type: 'DOUBLE', status: 'ACTIVE', maxGuests: 2 },
    ],
    booking: [
      {
        id: 'b1',
        confirmationCode: 'RG-AAAAAA',
        propertyId: 'p1',
        roomId: 'r-whole',
        guestName: 'Ana',
        guestEmail: 'ana@a.com',
        guestCount: 2,
        status: 'CANCELLED',
        checkIn: day('2026-03-10'),
        checkOut: day('2026-03-14'),
        ownerNotes: null,
      },
      ...(conflict
        ? [
            {
              id: 'b2',
              confirmationCode: 'RG-BBBBBB',
              propertyId: 'p1',
              roomId: 'r1',
              guestName: 'Bia',
              guestEmail: 'bia@b.com',
              guestCount: 2,
              status: 'CONFIRMED',
              checkIn: day('2026-03-10'),
              checkOut: day('2026-03-14'),
              ownerNotes: null,
            },
          ]
        : []),
    ],
    blockedDate: [],
    roomBlockedDate: [],
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  mockAuth.mockReset()
  mockAuth.mockResolvedValue({ user: owner })
})

describe('PATCH /api/reservations/[id] reactivation conflict (S4)', () => {
  it('answers a clean 409 and leaves the cancelled booking untouched when reactivation overlaps another active booking', async () => {
    seedCancelledWholeHouse(true)

    const res = await patch('b1', { status: 'CONFIRMED' })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      data: null,
      error: 'The selected option is not available for these dates',
    })
    expect(tables.booking.find((b) => b.id === 'b1')?.status).toBe('CANCELLED')
    expect(tables.roomBlockedDate).toHaveLength(0)
  })

  it('reactivates a free cancelled booking (200) and restores the sibling blocks', async () => {
    seedCancelledWholeHouse(false)

    const res = await patch('b1', { status: 'CONFIRMED' })

    expect(res.status).toBe(200)
    expect((await res.json()).data.status).toBe('CONFIRMED')
    expect(tables.booking.find((b) => b.id === 'b1')?.status).toBe('CONFIRMED')
    expect(tables.roomBlockedDate).toHaveLength(4) // r1 x 4 nights
    expect(tables.roomBlockedDate.every((b) => b.roomId === 'r1' && b.reason === 'Entire place booked')).toBe(true)
  })
})
