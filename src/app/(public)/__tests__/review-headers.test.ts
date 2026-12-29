import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { auth } from '@/shared/lib/auth'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn(async () => null) }))

const mockAuth = auth as unknown as jest.Mock

function run(path: string) {
  mockAuth.mockResolvedValue(null)
  return proxy(new NextRequest(`http://localhost${path}`))
}

describe('review page response headers', () => {
  it('sends no-referrer and X-Robots-Tag noindex for /review/*', async () => {
    const res = await run('/review/b1?token=abc')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  it('does not change headers of other public pages (preserved)', async () => {
    const res = await run('/about')
    expect(res.headers.get('referrer-policy')).toBeNull()
    expect(res.headers.get('x-robots-tag')).toBeNull()
  })
})
