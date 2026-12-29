import { buildSecurityHeaders } from '../securityHeaders'

type Header = { key: string; value: string }

function flat(env: 'development' | 'production'): Header[] {
  return buildSecurityHeaders(env).flatMap((rule) => rule.headers)
}
const valueOf = (headers: Header[], name: string) => headers.find((h) => h.key === name)?.value
const scriptSrc = (headers: Header[]) =>
  valueOf(headers, 'Content-Security-Policy')!
    .split('; ')
    .find((d) => d.startsWith('script-src'))!

describe('buildSecurityHeaders (S31)', () => {
  it("allows 'unsafe-eval' in script-src only in development", () => {
    expect(scriptSrc(flat('development'))).toContain("'unsafe-eval'")
    expect(scriptSrc(flat('production'))).not.toContain("'unsafe-eval'")
  })

  it('sends Strict-Transport-Security only in production', () => {
    expect(valueOf(flat('production'), 'Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    )
    expect(valueOf(flat('development'), 'Strict-Transport-Security')).toBeUndefined()
  })

  it("keeps 'unsafe-inline' for script-src (Next inline bootstrap scripts) in production", () => {
    expect(scriptSrc(flat('production'))).toContain("'unsafe-inline'")
  })

  it('applies every rule to all paths', () => {
    for (const env of ['development', 'production'] as const) {
      expect(buildSecurityHeaders(env).every((rule) => rule.source === '/(.*)')).toBe(true)
    }
  })

  it.each(['development', 'production'] as const)('keeps the other hardening headers in %s', (env) => {
    const headers = flat(env)
    expect(valueOf(headers, 'X-Frame-Options')).toBe('DENY')
    expect(valueOf(headers, 'X-Content-Type-Options')).toBe('nosniff')
    expect(valueOf(headers, 'Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(valueOf(headers, 'Content-Security-Policy')).toContain("default-src 'self'")
  })
})

describe('CSP map tiles', () => {
  it('lets the property map load its OpenStreetMap tiles as images only', () => {
    const csp = buildSecurityHeaders('production')[0].headers.find((h) => h.key === 'Content-Security-Policy')!.value
    const directives = csp.split('; ')
    expect(directives.filter((d) => d.includes('https://*.tile.openstreetmap.org'))).toEqual([
      expect.stringMatching(/^img-src /),
    ])
  })
})
