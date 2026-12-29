import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { auth } from '@/shared/lib/auth'
import { REVIEW_TOKEN_MAX_AGE, reviewTokenCookieName } from '@/domains/review/lib/reviewTokenCookie'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn(async () => null) }))

const mockAuth = auth as unknown as jest.Mock

function run(path: string) {
  mockAuth.mockResolvedValue(null)
  return proxy(new NextRequest(`http://localhost${path}`))
}

describe('review page response headers', () => {
  it('sends no-referrer and X-Robots-Tag noindex for /review/*', async () => {
    const res = await run('/review/b1')
    expect(res.status).toBe(200)
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('moves a GET token query into an HttpOnly cookie and redirects to the clean URL', async () => {
    const res = await run('/review/b1?token=abc&lang=en')
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('http://localhost/review/b1?lang=en')
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain(`${reviewTokenCookieName('b1')}=abc`)
    expect(setCookie).toMatch(/HttpOnly/i)
    expect(setCookie).toMatch(/SameSite=lax/i)
    expect(setCookie).toMatch(/Path=\//i)
    expect(setCookie).toContain(`Max-Age=${REVIEW_TOKEN_MAX_AGE}`)
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('does not change headers of other public pages (preserved)', async () => {
    const res = await run('/about')
    expect(res.headers.get('referrer-policy')).toBeNull()
    expect(res.headers.get('x-robots-tag')).toBeNull()
  })
})
