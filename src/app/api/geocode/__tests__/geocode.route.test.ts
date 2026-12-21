import { NextRequest } from 'next/server'
import { GET } from '../route'
import { auth } from '@/shared/lib/auth'
import { checkRateLimit } from '@/shared/lib/rateLimiter'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: {} }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const mockLimit = checkRateLimit as jest.Mock
const mockFetch = jest.fn()

const get = (qs = 'city=Lisboa&address=Rua%20Augusta') =>
  GET(new NextRequest(`http://localhost/api/geocode?${qs}`))

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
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

  it('identifies the app to Nominatim in the User-Agent', async () => {
    await get()
    const [url, init] = mockFetch.mock.calls[0] as [string, { headers: Record<string, string> }]
    expect(url).toContain('https://nominatim.openstreetmap.org/search?q=')
    expect(init.headers['User-Agent']).toMatch(/^ReservationGonzalo\/\d+\.\d+ \(.+@.+\)$/)
  })

  it('400 for a missing city, before limiting or calling Nominatim', async () => {
    const res = await get('address=x')
    expect(res.status).toBe(400)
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
