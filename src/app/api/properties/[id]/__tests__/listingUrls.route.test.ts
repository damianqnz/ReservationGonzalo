import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { PATCH } from '@/app/api/properties/[id]/route'
import { tables, resetTables } from '@/shared/lib/__tests__/helpers/fakeDb'
import { owner1 } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/cloudinary-server', () => ({ deleteImage: jest.fn() }))
jest.mock('@/shared/lib/cloudinary', () => ({ getImageUrl: jest.fn() }))
jest.mock('@/domains/booking/services/availabilityService', () => ({ checkAvailability: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock

const patch = (id: string, body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/properties/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  )

function seed() {
  resetTables({
    property: [
      {
        id: 'p1',
        ownerId: 'o1',
        slug: 'casa-mo',
        title: 'Casa M&O',
        status: 'ACTIVE',
        pricePerNight: 100,
        airbnbUrl: null,
        bookingUrl: null,
      },
    ],
  })
}

beforeEach(() => {
  seed()
  mockAuth.mockResolvedValue({ user: owner1 })
})

describe('PATCH /api/properties/[id] — listing URLs (S5)', () => {
  it('saves valid https Airbnb and Booking URLs and returns them in the contract', async () => {
    const res = await patch('p1', {
      airbnbUrl: 'https://www.airbnb.com/rooms/12345',
      bookingUrl: 'https://www.booking.com/hotel/pt/casa-mo.html',
    })

    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.error).toBeNull()
    expect(json.data).toMatchObject({ id: 'p1', title: 'Casa M&O', slug: 'casa-mo' })
    expect(tables.property[0].airbnbUrl).toBe('https://www.airbnb.com/rooms/12345')
    expect(tables.property[0].bookingUrl).toBe('https://www.booking.com/hotel/pt/casa-mo.html')
  })

  it('clears both URLs to null when sent empty', async () => {
    tables.property[0].airbnbUrl = 'https://www.airbnb.com/rooms/1'
    tables.property[0].bookingUrl = 'https://www.booking.com/hotel/1'

    const res = await patch('p1', { airbnbUrl: '', bookingUrl: '' })

    expect(res.status).toBe(200)
    expect(tables.property[0].airbnbUrl).toBeNull()
    expect(tables.property[0].bookingUrl).toBeNull()
  })

  it('rejects http or wrong-platform URLs with 400 and leaves the stored values untouched', async () => {
    tables.property[0].airbnbUrl = 'https://www.airbnb.com/rooms/1'
    tables.property[0].bookingUrl = 'https://www.booking.com/hotel/1'

    const bad = [
      { airbnbUrl: 'http://www.airbnb.com/rooms/2' },
      { airbnbUrl: 'https://evil-airbnb.com/rooms/2' },
      { bookingUrl: 'https://www.airbnb.com/rooms/2' },
      { bookingUrl: 'https://booking.com.evil.com/hotel/2' },
    ]

    for (const body of bad) {
      const res = await patch('p1', body)
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.data).toBeNull()
      expect(typeof json.error).toBe('string')
      expect(json.details).toBeDefined()
    }

    expect(tables.property[0].airbnbUrl).toBe('https://www.airbnb.com/rooms/1')
    expect(tables.property[0].bookingUrl).toBe('https://www.booking.com/hotel/1')
  })

  it('keeps the previous PATCH behaviour: a title-only update still works and leaves the URLs alone', async () => {
    tables.property[0].airbnbUrl = 'https://www.airbnb.com/rooms/1'
    tables.property[0].bookingUrl = null

    const res = await patch('p1', { title: 'Casa M&O Parede' })

    expect(res.status).toBe(200)
    expect(tables.property[0].title).toBe('Casa M&O Parede')
    expect(tables.property[0].airbnbUrl).toBe('https://www.airbnb.com/rooms/1')
    expect(tables.property[0].bookingUrl).toBeNull()

    const empty = await patch('p1', {})
    expect(empty.status).toBe(400)
  })
})
