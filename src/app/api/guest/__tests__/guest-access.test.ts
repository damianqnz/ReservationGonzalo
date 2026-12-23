import { NextRequest } from 'next/server'
import { GET as lookup } from '@/app/api/guest/bookings/route'
import { GET as detail } from '@/app/api/guest/bookings/[id]/route'
import { GET as pdf } from '@/app/api/guest/bookings/[id]/pdf/route'
import { createGuestAccessToken, guestAccessCookieName } from '@/domains/booking/services/guestService'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))

const base = 'http://localhost/api/guest/bookings'

function cookieFor(code: string): string {
  return `${guestAccessCookieName(code)}=${createGuestAccessToken(code)}`
}

function req(url: string, cookie?: string) {
  return new NextRequest(url, cookie ? { headers: { cookie } } : undefined)
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret-for-guest-access'
})

beforeEach(() => {
  seedTwoOwners()
  // Fields the PDF needs from a full booking row
  tables.booking[0] = {
    ...tables.booking[0],
    checkOut: new Date('2026-05-03T00:00:00Z'),
    nights: 2,
    pricePerNight: 50,
    cleaningFee: 0,
    securityDeposit: 0,
    currency: 'EUR',
    paymentStatus: 'PAID',
    guestCount: 2,
  }
  jest.clearAllMocks()
  ;(checkRateLimit as jest.Mock).mockResolvedValue(true)
})

describe('guest detail and pdf rate limits (S16)', () => {
  const spoofed = { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }

  it('detail: 10 / 15 min keyed by the last x-forwarded-for hop', async () => {
    await detail(
      new NextRequest(`${base}/b1?code=RG-AAAAAA`, { headers: spoofed }),
      ctx('b1'),
    )
    expect(checkRateLimit).toHaveBeenCalledWith(
      'guest-booking-detail:203.0.113.7',
      10,
      15 * 60 * 1000,
    )
  })

  it('detail: 429 when limited, without reading the booking', async () => {
    ;(checkRateLimit as jest.Mock).mockResolvedValue(false)
    const res = await detail(req(`${base}/b1?code=RG-AAAAAA`), ctx('b1'))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ data: null, error: 'Too many requests' })
    expect(db.booking.findFirst).not.toHaveBeenCalled()
    expect(db.booking.findUnique).not.toHaveBeenCalled()
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })

  it('pdf: 5 / 15 min keyed by the last x-forwarded-for hop', async () => {
    await pdf(new NextRequest(`${base}/b1/pdf?code=RG-AAAAAA`, { headers: spoofed }), ctx('b1'))
    expect(checkRateLimit).toHaveBeenCalledWith('guest-pdf:203.0.113.7', 5, 15 * 60 * 1000)
  })

  it('pdf: 429 when limited, without reading the booking', async () => {
    ;(checkRateLimit as jest.Mock).mockResolvedValue(false)
    const res = await pdf(req(`${base}/b1/pdf?code=RG-AAAAAA`), ctx('b1'))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ data: null, error: 'Too many requests' })
    expect(db.booking.findFirst).not.toHaveBeenCalled()
    expect(db.booking.findUnique).not.toHaveBeenCalled()
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })
})

describe('GET /api/guest/bookings sets the access proof', () => {
  it('sets an httpOnly access cookie bound to the code after a successful email + code lookup', async () => {
    const res = await lookup(req(`${base}?email=ana@a.com&code=RG-AAAAAA`))
    expect(res.status).toBe(200)
    const cookie = res.cookies.get(guestAccessCookieName('RG-AAAAAA'))
    expect(cookie?.value).toBeTruthy()
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i)
    expect(res.headers.get('set-cookie')).toMatch(/SameSite=lax/i)
    // the cookie value is accepted as proof by the detail route
    const next = await detail(req(`${base}/b1?code=RG-AAAAAA`, `${cookie!.name}=${cookie!.value}`), ctx('b1'))
    expect(next.status).toBe(200)
  })

  it('sets no cookie when the email does not match the code', async () => {
    const res = await lookup(req(`${base}?email=bruno@b.com&code=RG-AAAAAA`))
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual([])
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('sets no cookie on an invalid lookup', async () => {
    const res = await lookup(req(`${base}?code=RG-AAAAAA`))
    expect(res.status).toBe(400)
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('GET /api/guest/bookings/[id] requires the access proof', () => {
  it('returns 403 for a correct code without the access cookie, and logs nothing', async () => {
    const res = await detail(req(`${base}/b1?code=RG-AAAAAA`), ctx('b1'))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ data: null, error: 'Forbidden' })
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })

  it('returns 403 when the cookie was issued for another code', async () => {
    const res = await detail(req(`${base}/b1?code=RG-AAAAAA`, cookieFor('RG-BBBBBB')), ctx('b1'))
    expect(res.status).toBe(403)
    expect((await res.json()).data).toBeNull()
  })

  it('answers an unknown id and a wrong code with the same 404, so a valid id is not distinguishable', async () => {
    const unknownId = await detail(req(`${base}/nope?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('nope'))
    const wrongCode = await detail(req(`${base}/b2?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('b2'))
    expect(unknownId.status).toBe(404)
    expect(wrongCode.status).toBe(404)
    expect(await wrongCode.json()).toEqual(await unknownId.json())
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })

  it('does not reveal whether an id exists when there is no proof (403 for both)', async () => {
    const unknownId = await detail(req(`${base}/nope?code=RG-AAAAAA`), ctx('nope'))
    const realId = await detail(req(`${base}/b1?code=RG-ZZZZZZ`), ctx('b1'))
    expect(unknownId.status).toBe(403)
    expect(realId.status).toBe(403)
    expect(await realId.json()).toEqual(await unknownId.json())
  })

  it('returns the booking with a valid cookie for its code', async () => {
    const res = await detail(req(`${base}/b1?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('b1'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.error).toBeNull()
    expect(body.data.id).toBe('b1')
    expect(db.guestAccess.create).toHaveBeenCalledTimes(1)
  })

  it('keeps returning 400 when the code param is missing (preserved)', async () => {
    const res = await detail(req(`${base}/b1`, cookieFor('RG-AAAAAA')), ctx('b1'))
    expect(res.status).toBe(400)
  })
})

describe('GET /api/guest/bookings/[id]/pdf requires the access proof', () => {
  it('returns 403 JSON, not a PDF, without the access cookie', async () => {
    const res = await pdf(req(`${base}/b1/pdf?code=RG-AAAAAA`), ctx('b1'))
    expect(res.status).toBe(403)
    expect(res.headers.get('content-type')).toMatch(/application\/json/)
    expect((await res.json()).data).toBeNull()
  })

  it('answers an unknown id and a wrong code with the same 404', async () => {
    const unknownId = await pdf(req(`${base}/nope/pdf?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('nope'))
    const wrongCode = await pdf(req(`${base}/b2/pdf?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('b2'))
    expect(unknownId.status).toBe(404)
    expect(wrongCode.status).toBe(404)
    expect(await wrongCode.json()).toEqual(await unknownId.json())
  })

  it('returns the PDF with a valid cookie for the code', async () => {
    const res = await pdf(req(`${base}/b1/pdf?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('b1'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toContain('reserva-RG-AAAAAA.pdf')
  })
})

describe('guest lookup audit write never fails the lookup (L11 R4-2)', () => {
  it('lookup still answers 200 with the booking and the cookie when the GuestAccess write fails, and logs it', async () => {
    const failure = new Error('audit table down')
    ;(db.guestAccess.create as jest.Mock).mockRejectedValueOnce(failure)
    const res = await lookup(req(`${base}?email=ana@a.com&code=RG-AAAAAA`))
    expect(res.status).toBe(200)
    expect((await res.json()).data).toHaveLength(1)
    expect(res.cookies.get(guestAccessCookieName('RG-AAAAAA'))?.value).toBeTruthy()
    expect(logError).toHaveBeenCalledWith('guestService:logGuestAccess', failure, { bookingId: 'b1' })
  })

  it('detail still answers 200 when the audit write throws synchronously', async () => {
    ;(db.guestAccess.create as jest.Mock).mockImplementationOnce(() => {
      throw new Error('client closed')
    })
    const res = await detail(req(`${base}/b1?code=RG-AAAAAA`, cookieFor('RG-AAAAAA')), ctx('b1'))
    expect(res.status).toBe(200)
    expect(logError).toHaveBeenCalledTimes(1)
  })

  it('lookup email match stays case-insensitive and the code stays case-sensitive (preserved)', async () => {
    expect((await (await lookup(req(`${base}?email=ANA@A.COM&code=RG-AAAAAA`))).json()).data).toHaveLength(1)
    expect((await (await lookup(req(`${base}?email=ana@a.com&code=rg-aaaaaa`))).json()).data).toEqual([])
  })
})

describe('missing signing secret answers a generic 503 (L12 R4-2)', () => {
  const saved = { auth: process.env.AUTH_SECRET, next: process.env.NEXTAUTH_SECRET }
  // unexpired, so the signature check (which needs the secret) is reached
  const liveCookie = `rg_guest_RG-AAAAAA=${Math.floor(Date.now() / 1000) + 3600}.sig`
  const SERVICE_DOWN = { data: null, error: 'Service temporarily unavailable.' }

  beforeEach(() => {
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
  })
  afterEach(() => {
    process.env.AUTH_SECRET = saved.auth
    if (saved.next === undefined) delete process.env.NEXTAUTH_SECRET
    else process.env.NEXTAUTH_SECRET = saved.next
  })

  it('lookup: 503, no cookie, logged', async () => {
    const res = await lookup(req(`${base}?email=ana@a.com&code=RG-AAAAAA`))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual(SERVICE_DOWN)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(logError).toHaveBeenCalledWith('guest/bookings:GET', expect.any(Error))
  })

  it('detail: 503 with no booking data and no audit write', async () => {
    const res = await detail(req(`${base}/b1?code=RG-AAAAAA`, liveCookie), ctx('b1'))
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual(SERVICE_DOWN)
    expect(db.guestAccess.create).not.toHaveBeenCalled()
  })

  it('pdf: 503 JSON instead of a PDF', async () => {
    const res = await pdf(req(`${base}/b1/pdf?code=RG-AAAAAA`, liveCookie), ctx('b1'))
    expect(res.status).toBe(503)
    expect(res.headers.get('content-type')).toMatch(/application\/json/)
    expect(await res.json()).toEqual(SERVICE_DOWN)
  })

  it('a failure that is not the missing secret is still a 500 (preserved)', async () => {
    process.env.AUTH_SECRET = 'test-secret-for-guest-access'
    ;(db.booking.findFirst as jest.Mock).mockRejectedValueOnce(new Error('db down'))
    const res = await lookup(req(`${base}?email=ana@a.com&code=RG-AAAAAA`))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error' })
  })
})
