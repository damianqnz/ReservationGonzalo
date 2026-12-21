import { NextRequest } from 'next/server'
import { GET } from '@/app/api/guest/bookings/route'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(() => true) }))

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/guest/bookings?${qs}`))

beforeEach(() => {
  seedTwoOwners()
  jest.clearAllMocks()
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
