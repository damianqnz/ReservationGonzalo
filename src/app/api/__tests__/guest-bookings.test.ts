import { NextRequest } from 'next/server'
import { GET } from '@/app/api/guest/bookings/route'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db } from '@/shared/lib/__tests__/helpers/fakeDb'
import { checkRateLimit } from '@/shared/lib/rateLimiter'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/guest/bookings?${qs}`))

const mockLimit = checkRateLimit as jest.Mock

beforeEach(() => {
  seedTwoOwners()
  jest.clearAllMocks()
  mockLimit.mockResolvedValue(true)
})

describe('GET /api/guest/bookings rate limit (S16)', () => {
  it('limits 5 lookups / 15 min keyed by the last x-forwarded-for hop, not the spoofable first', async () => {
    await GET(
      new NextRequest('http://localhost/api/guest/bookings?email=ana@a.com&code=RG-AAAAAA', {
        headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' },
      }),
    )
    expect(mockLimit).toHaveBeenCalledWith('guest-bookings:203.0.113.7', 5, 15 * 60 * 1000)
  })

  it('answers 429 when the limit is exceeded and reads no bookings', async () => {
    mockLimit.mockResolvedValue(false)
    const res = await get('email=ana@a.com&code=RG-AAAAAA')
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ data: null, error: 'Too many requests' })
    expect(db.booking.findMany).not.toHaveBeenCalled()
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })
})

describe('GET /api/guest/bookings (S17 lookup)', () => {
  it('rejects an email-only lookup and returns no bookings', async () => {
    const res = await get('email=ana@a.com')
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expect(db.booking.findMany).not.toHaveBeenCalled()
  })

  it('rejects a code-only lookup', async () => {
    const res = await get('code=RG-AAAAAA')
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
  })

  it('returns the booking when email and code match (email is case-insensitive)', async () => {
    const res = await get('email=ANA@a.com&code=RG-AAAAAA')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.error).toBeNull()
    expect(body.data.map((b: { id: string }) => b.id)).toEqual(['b1'])
    expect(db.guestAccess.create).toHaveBeenCalledTimes(1)
  })

  it('returns an empty list when the code belongs to a different email, without logging access', async () => {
    const res = await get('email=bruno@b.com&code=RG-AAAAAA')
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual([])
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })

  it('returns an empty list for an unknown code', async () => {
    const res = await get('email=ana@a.com&code=RG-ZZZZZZ')
    expect((await res.json()).data).toEqual([])
  })
})
