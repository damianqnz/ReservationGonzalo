/** @jest-environment node */
import { NextRequest } from 'next/server'
import { GET } from '../access/route'
import { logGuestAccess, openGuestLink } from '@/domains/booking/services/guestService'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { logError } from '@/shared/lib/logger'

jest.mock('@/domains/booking/services/guestService', () => ({
  openGuestLink: jest.fn(),
  logGuestAccess: jest.fn(),
  guestAccessCookie: (code: string) => ({ name: `rg_guest_${code}`, value: 'proof', httpOnly: true, path: '/' }),
}))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const call = () =>
  GET(new NextRequest('http://localhost/api/guest/access?token=tok', { headers: { 'x-forwarded-for': '203.0.113.7' } }))

const expectFallback = (res: Response) => {
  expect(res.status).toBe(303)
  expect(res.headers.get('location')).toBe('/login?tab=guest&link=invalid')
  expect(res.headers.get('set-cookie')).toBeNull()
  expect(res.headers.get('cache-control')).toBe('no-store')
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.mocked(checkRateLimit).mockResolvedValue(true)
  jest.mocked(openGuestLink).mockResolvedValue({ id: 'b1', confirmationCode: 'RG-AAAAAA', guestEmail: 'a@a.com' })
})

describe('GET /api/guest/access', () => {
  it('trades a valid token for the cookie and a clean portal address', async () => {
    const res = await call()

    expect(openGuestLink).toHaveBeenCalledWith('tok')
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/portal/RG-AAAAAA')
    expect(res.headers.get('set-cookie')).toContain('rg_guest_RG-AAAAAA=proof')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(logGuestAccess).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 'b1', ipAddress: '203.0.113.7' }))
  })

  it('sends an invalid token to the email and code form', async () => {
    jest.mocked(openGuestLink).mockResolvedValue(null)
    expectFallback(await call())
    expect(logGuestAccess).not.toHaveBeenCalled()
  })

  it('does not even read the token when rate limited', async () => {
    jest.mocked(checkRateLimit).mockResolvedValue(false)
    expectFallback(await call())
    expect(checkRateLimit).toHaveBeenCalledWith('guest-access-link:203.0.113.7', 30, 15 * 60 * 1000)
    expect(openGuestLink).not.toHaveBeenCalled()
  })

  it('answers an error the same way, and logs it', async () => {
    jest.mocked(openGuestLink).mockRejectedValue(new Error('db down'))
    expectFallback(await call())
    expect(logError).toHaveBeenCalledWith('guest/access:GET', expect.any(Error))
  })
})
