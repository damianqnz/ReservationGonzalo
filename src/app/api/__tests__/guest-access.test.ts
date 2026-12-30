import { NextRequest } from 'next/server'
import { GET } from '@/app/api/guest/access/route'
import { createGuestLinkToken } from '@/domains/booking/services/guestLink'
import { guestAccessCookieName, verifyGuestAccessToken } from '@/domains/booking/services/guestService'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const booking = { id: 'b1', confirmationCode: 'RG-AAAAAA', checkOut: new Date(Date.now() + 3 * 24 * 3600_000) }
const open = (query: string) => GET(new NextRequest(`http://localhost/api/guest/access${query}`))
const NEUTRAL = '/login?tab=guest&link=invalid'

beforeEach(() => {
  seedTwoOwners()
  tables.booking[0] = { ...tables.booking[0], ...booking }
  jest.clearAllMocks()
})

function expectPrivate(res: Response) {
  expect(res.headers.get('cache-control')).toBe('no-store')
  expect(res.headers.get('referrer-policy')).toBe('no-referrer')
  expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
}

describe('GET /api/guest/access', () => {
  it('sets the access cookie and redirects to the booking, dropping the token', async () => {
    const res = await open(`?token=${createGuestLinkToken(booking)}`)
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/portal/RG-AAAAAA')
    const cookie = res.headers.get('set-cookie')!
    const value = decodeURIComponent(cookie.split(';')[0].split('=')[1])
    expect(cookie).toContain(`${guestAccessCookieName('RG-AAAAAA')}=`)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=lax/i)
    expect(cookie).toContain('Max-Age=7200')
    expect(verifyGuestAccessToken('RG-AAAAAA', value)).toBe(true)
    expect(db.guestAccess.create).toHaveBeenCalled()
    expectPrivate(res)
  })

  it.each([
    ['no token', () => ''],
    ['a bare booking id', () => '?token=b1'],
    ['an expired token', () => `?token=${createGuestLinkToken({ ...booking, checkOut: new Date('2020-01-01') })}`],
    ['the token of another booking', () => `?token=${createGuestLinkToken(booking).replace(/^b1\./, 'b2.')}`],
    ['an unknown booking', () => `?token=${createGuestLinkToken({ ...booking, id: 'zz' })}`],
  ])('answers %s with the same neutral redirect and no cookie', async (_label, query) => {
    const res = await open(query())
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe(NEUTRAL)
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(db.guestAccess.create).not.toHaveBeenCalled()
    expectPrivate(res)
  })

  it('ignores any destination in the query (no open redirect)', async () => {
    const res = await open(`?token=${createGuestLinkToken(booking)}&next=https://evil.example&redirect=//evil.example`)
    expect(res.headers.get('location')).toBe('/portal/RG-AAAAAA')
  })

  it('is rate limited with the same neutral redirect', async () => {
    ;(checkRateLimit as jest.Mock).mockResolvedValueOnce(false)
    const res = await open(`?token=${createGuestLinkToken(booking)}`)
    expect(res.headers.get('location')).toBe(NEUTRAL)
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('never logs the token when the lookup fails', async () => {
    const token = createGuestLinkToken(booking)
    db.booking.findUnique.mockRejectedValueOnce(new Error('db down'))
    const res = await open(`?token=${token}`)
    expect(res.headers.get('location')).toBe(NEUTRAL)
    expect(logError).toHaveBeenCalled()
    expect(JSON.stringify((logError as jest.Mock).mock.calls)).not.toContain(token.split('.')[2])
  })
})
