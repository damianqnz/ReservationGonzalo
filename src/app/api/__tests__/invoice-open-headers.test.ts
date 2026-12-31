/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config, proxy } from '@/proxy'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn(async () => null) }))

// next.config's global Referrer-Policy replaces a route's own: only the proxy can override it
describe('the redirect to InvoiceXpress', () => {
  const path = '/api/dashboard/invoices/abc/open'

  it('goes through the proxy, which sends no referrer', async () => {
    expect(unstable_doesMiddlewareMatch({ config, url: path })).toBe(true)
    const res = await proxy(new NextRequest(`http://localhost${path}`))
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    // The route itself answers 401: the proxy must not turn an API call into a login page
    expect(res.headers.get('location')).toBeNull()
  })

  it.each(['/api/dashboard/invoices', '/api/dashboard/invoices/abc', '/api/dashboard/invoices/abc/pdf'])(
    'leaves %s out of the proxy',
    (url) => {
      expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false)
    },
  )
})
