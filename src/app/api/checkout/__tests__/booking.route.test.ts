import { NextRequest } from 'next/server'
import { GET } from '../booking/[id]/route'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => ({
  db: { booking: { findUnique: jest.fn() } },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))

const mockFind = (db as unknown as { booking: { findUnique: jest.Mock } }).booking.findUnique

const ID = 'clh3am9z40000abcdefghijkl'
const future = () => new Date(Date.now() + 10 * 60 * 1000)
const past = () => new Date(Date.now() - 60 * 1000)

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    confirmationCode: 'RG-AAAAAA',
    guestName: 'Ana A',
    guestEmail: 'ana@a.com',
    guestPhone: '+351911111234',
    guestCount: 2,
    checkIn: new Date('2026-05-01T00:00:00Z'),
    checkOut: new Date('2026-05-03T00:00:00Z'),
    nights: 2,
    pricePerNight: 50,
    cleaningFee: 10,
    securityDeposit: 0,
    totalPrice: 110,
    currency: 'EUR',
    status: 'PENDING',
    paymentStatus: 'UNPAID',
    expiresAt: future(),
    ownerNotes: 'secret note',
    paymentIntentId: 'pi_123',
    property: {
      id: 'p1', title: 'Casa A', slug: 'casa-a', address: 'Rua 1', city: 'Lisboa', country: 'PT',
      checkInTime: '15:00', checkOutTime: '11:00', cancellationPolicy: 'FLEXIBLE', ownerId: 'o1',
      images: [{ url: 'https://img/x.jpg', alt: null }],
    },
    room: { id: 'r1', name: 'Room 1', type: 'DOUBLE' },
    ...overrides,
  }
}

const get = (id = ID) =>
  GET(new NextRequest(`http://localhost/api/checkout/booking/${id}`), { params: Promise.resolve({ id }) })

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  ;(jest.requireMock('@/shared/lib/rateLimiter') as { checkRateLimit: jest.Mock }).checkRateLimit.mockResolvedValue(true)
  mockFind.mockImplementation(async ({ where }: { where: { id: string } }) => (where.id === ID ? row() : null))
})

describe('GET /api/checkout/booking/[id]', () => {
  it('returns the pending booking whose hold has not expired, with only what the checkout page renders', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    const { data, error } = await res.json()
    expect(error).toBeNull()
    expect(data).toMatchObject({
      id: ID, nights: 2, totalPrice: 110, status: 'PENDING', paymentStatus: 'UNPAID',
      property: { id: 'p1', slug: 'casa-a', title: 'Casa A', city: 'Lisboa' },
      room: { id: 'r1' },
    })
    const body = JSON.stringify(data)
    for (const leaked of ['secret note', 'pi_123', 'RG-AAAAAA', 'o1', 'Rua 1']) expect(body).not.toContain(leaked)
  })

  it('returns the stored coupon discount, so a reload shows the amount that will be charged', async () => {
    mockFind.mockResolvedValue(row({ discountAmount: 25 }))
    const { data } = await (await get()).json()
    expect(data).toMatchObject({ totalPrice: 110, discountAmount: 25 })
  })

  it('returns the adults/children breakdown for the checkout summary (S5)', async () => {
    mockFind.mockResolvedValueOnce(row({ guestCount: 3, adults: 2, children: 1 }))
    const { data } = await (await get()).json()
    expect(data.adults).toBe(2)
    expect(data.children).toBe(1)

    mockFind.mockResolvedValueOnce(row({ adults: null, children: 0 }))
    const legacy = await (await get()).json()
    expect(legacy.data.adults).toBeNull()
    expect(legacy.data.children).toBe(0)
  })

  it('masks the guest name to first name + initial (L12 R1-001)', async () => {
    mockFind.mockResolvedValueOnce(row({ guestName: 'Ana Maria Silva' }))
    const { data } = await (await get()).json()
    expect(data.guestName).toBe('Ana S.')
    expect(JSON.stringify(data)).not.toContain('Silva')
  })

  it('masks the guest email and phone', async () => {
    const { data } = await (await get()).json()
    expect(data.guestEmail).toBe('an***@a.com')
    expect(data.guestPhone).not.toContain('91111')
    expect(data.guestPhone).toMatch(/234$/)
  })

  it('answers 404 for an unknown id', async () => {
    const res = await get('nope')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ data: null, error: 'Booking not found.' })
  })

  it('answers the same 404 for confirmed, cancelled, completed, expired and hold-less bookings', async () => {
    const unknown = await (await get('nope')).json()
    const cases = [
      row({ status: 'CONFIRMED' }),
      row({ status: 'CANCELLED' }),
      row({ status: 'COMPLETED' }),
      row({ expiresAt: past() }),
      row({ expiresAt: null }),
    ]
    for (const c of cases) {
      mockFind.mockResolvedValueOnce(c)
      const res = await get()
      expect(res.status).toBe(404)
      expect(await res.json()).toEqual(unknown)
    }
  })

  it('answers 500 with the standard body when the database fails', async () => {
    mockFind.mockRejectedValueOnce(new Error('db down'))
    const res = await get()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error' })
    expect(logError).toHaveBeenCalledWith('checkout/booking/[id]:GET', expect.any(Error))
  })

  it('limits 30 requests / 15 min keyed by the last x-forwarded-for hop, not the spoofable first', async () => {
    const { checkRateLimit } = jest.requireMock('@/shared/lib/rateLimiter') as { checkRateLimit: jest.Mock }
    await GET(
      new NextRequest(`http://localhost/api/checkout/booking/${ID}`, {
        headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' },
      }),
      { params: Promise.resolve({ id: ID }) },
    )
    expect(checkRateLimit).toHaveBeenCalledWith('checkout-booking:203.0.113.7', 30, 15 * 60 * 1000)
  })

  it('answers 429 when the rate limit is exceeded, without querying', async () => {
    const { checkRateLimit } = jest.requireMock('@/shared/lib/rateLimiter') as { checkRateLimit: jest.Mock }
    checkRateLimit.mockResolvedValueOnce(false)
    const res = await get()
    expect(res.status).toBe(429)
    expect(mockFind).not.toHaveBeenCalled()
  })
})
