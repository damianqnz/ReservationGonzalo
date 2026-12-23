import { NextRequest } from 'next/server'
import { GET } from '../route'
import { auth } from '@/shared/lib/auth'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: {} }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const mockLimit = checkRateLimit as jest.Mock
const mockLogError = logError as jest.Mock
const mockFetch = jest.fn()

const get = (qs = 'city=Lisboa&address=Rua%20Augusta') =>
  GET(new NextRequest(`http://localhost/api/geocode?${qs}`))

/** Contact configuration read by the User-Agent builder; none set by default. */
const contactKeys = ['NOMINATIM_CONTACT', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_APP_URL'] as const
const savedEnv: Record<string, string | undefined> = {}

beforeAll(() => {
  for (const key of contactKeys) {
    savedEnv[key] = process.env[key]
    delete process.env[key]
  }
})

afterAll(() => {
  for (const key of contactKeys) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
})

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  process.env.NOMINATIM_CONTACT = 'https://reservationgonzalo.pt/contact'
  global.fetch = mockFetch as unknown as typeof fetch
  mockLimit.mockResolvedValue(true)
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => [{ lat: '38.71', lon: '-9.13', display_name: 'Rua Augusta, Lisboa' }],
  })
})

describe('GET /api/geocode access (S25)', () => {
  it('401 without a session, and Nominatim is never called', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await get()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ data: null, error: 'Unauthorized.' })
    expect(mockFetch).not.toHaveBeenCalled()
    expect(mockLimit).not.toHaveBeenCalled()
  })

  it('403 for a guest session, and Nominatim is never called', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'g1', role: 'GUEST' } })
    const res = await get()
    expect(res.status).toBe(403)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it.each(['OWNER', 'ADMIN'])('%s gets the coordinates', async (role) => {
    mockAuth.mockResolvedValue({ user: { id: 'u1', role } })
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      data: { lat: 38.71, lng: -9.13, displayName: 'Rua Augusta, Lisboa' },
      error: null,
    })
  })
})

describe('GET /api/geocode behaviour', () => {
  beforeEach(() => mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'OWNER' } }))

  it('limits 1 request / second per user (Nominatim policy)', async () => {
    await get()
    expect(mockLimit).toHaveBeenCalledWith('geocode:u1', 1, 1000)
  })

  it('answers 429 when limited and does not call Nominatim', async () => {
    mockLimit.mockResolvedValue(false)
    const res = await get()
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ data: null, error: 'Too many requests. Please try again later.' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('identifies the app to Nominatim with the configured contact — never an invented address', async () => {
    await get()
    const [url, init] = mockFetch.mock.calls[0] as [string, { headers: Record<string, string> }]
    expect(url).toContain('https://nominatim.openstreetmap.org/search?q=')
    expect(init.headers['User-Agent']).toBe(
      'ReservationGonzalo/1.0 (+https://reservationgonzalo.pt/contact)',
    )
    expect(init.headers['User-Agent']).not.toContain('@')
    expect(mockLogError).not.toHaveBeenCalled()
  })

  it('falls back to NEXT_PUBLIC_SITE_URL, then NEXT_PUBLIC_APP_URL, for the contact', async () => {
    delete process.env.NOMINATIM_CONTACT
    process.env.NEXT_PUBLIC_SITE_URL = 'https://reservationgonzalo.pt'
    await get()
    delete process.env.NEXT_PUBLIC_SITE_URL
    process.env.NEXT_PUBLIC_APP_URL = 'https://app.reservationgonzalo.pt'
    await get()
    const uas = mockFetch.mock.calls.map(
      ([, call]) => (call as { headers: Record<string, string> }).headers['User-Agent'],
    )
    expect(uas).toEqual([
      'ReservationGonzalo/1.0 (+https://reservationgonzalo.pt)',
      'ReservationGonzalo/1.0 (+https://app.reservationgonzalo.pt)',
    ])
    expect(mockLogError).not.toHaveBeenCalled()
  })

  it('400 for a missing city, validated before the 1/s budget is consumed', async () => {
    const res = await get('address=x')
    expect(res.status).toBe(400)
    expect(mockLimit).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('404 when Nominatim finds nothing', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => [] })
    expect((await get()).status).toBe(404)
  })

  it('502 when Nominatim is unavailable', async () => {
    mockFetch.mockResolvedValue({ ok: false, json: async () => ({}) })
    expect((await get()).status).toBe(502)
  })
})

describe('GET /api/geocode User-Agent without any configured contact', () => {
  beforeEach(() => mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'OWNER' } }))

  it('sends a bare User-Agent and warns once per process, not per request', async () => {
    jest.resetModules()
    const { GET: freshGet } = await import('../route')
    const freshAuth = jest.mocked((await import('@/shared/lib/auth')).auth) as unknown as jest.Mock
    freshAuth.mockResolvedValue({ user: { id: 'u1', role: 'OWNER' } })
    const freshCheckRateLimit = jest.mocked((await import('@/shared/lib/rateLimiter')).checkRateLimit)
    freshCheckRateLimit.mockResolvedValue(true)
    const freshLogError = jest.mocked((await import('@/shared/lib/logger')).logError)

    delete process.env.NOMINATIM_CONTACT
    delete process.env.NEXT_PUBLIC_SITE_URL
    delete process.env.NEXT_PUBLIC_APP_URL

    const first = await freshGet(new NextRequest('http://localhost/api/geocode?city=Lisboa'))
    expect(first.status).toBe(200)
    const second = await freshGet(new NextRequest('http://localhost/api/geocode?city=Sintra'))
    expect(second.status).toBe(200)

    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(mockFetch.mock.calls[0][1]).toMatchObject({ headers: { 'User-Agent': 'ReservationGonzalo/1.0' } })
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ headers: { 'User-Agent': 'ReservationGonzalo/1.0' } })
    expect(freshLogError).toHaveBeenCalledTimes(1)
    expect(freshLogError.mock.calls[0][0]).toBe('geocode:userAgent')
  })
})
