import {
  SafeFetchError,
  assertPublicHttpsUrl,
  isPublicAddress,
  safeFetchText,
} from '../safeFetch'
import type { SafeFetchDeps } from '../safeFetch'

type Resolved = { address: string; family: number }

function deps(
  hosts: Record<string, Resolved[]>,
  responses: Array<{ status: number; location?: string | null; body?: string }>,
): { deps: SafeFetchDeps; request: jest.Mock; lookup: jest.Mock } {
  const lookup = jest.fn(async (host: string) => {
    const found = hosts[host]
    if (!found) throw new Error(`ENOTFOUND ${host}`)
    return found
  })
  const request = jest.fn()
  for (const r of responses) {
    request.mockResolvedValueOnce({ status: r.status, location: r.location ?? null, body: r.body ?? '' })
  }
  return { deps: { lookup, request }, request, lookup }
}

const PUBLIC: Resolved[] = [{ address: '93.184.216.34', family: 4 }]

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '169.254.0.1',
    '100.64.0.1',
    '100.127.255.255',
    '0.0.0.0',
    '192.0.0.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd00:ec2::254',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '::ffff:10.0.0.1',
    '2001:db8::1',
    '64:ff9b::7f00:1',
    '::ffff:0:127.0.0.1',
    '::ffff:0:7f00:1',
    '::ffff:0:169.254.169.254',
    'not-an-ip',
  ])('rejects %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(false)
  })

  it.each(['8.8.8.8', '93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'accepts %s',
    (ip) => {
      expect(isPublicAddress(ip)).toBe(true)
    },
  )
})

describe('assertPublicHttpsUrl', () => {
  it('rejects http URLs without resolving DNS', async () => {
    const { deps: d, lookup } = deps({}, [])
    await expect(assertPublicHttpsUrl('http://example.com/cal.ics', d)).rejects.toThrow(SafeFetchError)
    expect(lookup).not.toHaveBeenCalled()
  })

  it.each(['ftp://example.com/a.ics', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url'])(
    'rejects %s',
    async (url) => {
      const { deps: d } = deps({}, [])
      await expect(assertPublicHttpsUrl(url, d)).rejects.toThrow(SafeFetchError)
    },
  )

  it('rejects URLs with embedded credentials', async () => {
    const { deps: d } = deps({ 'example.com': PUBLIC }, [])
    await expect(assertPublicHttpsUrl('https://user:pw@example.com/a.ics', d)).rejects.toThrow(SafeFetchError)
  })

  it('rejects non-default ports', async () => {
    const { deps: d } = deps({ 'example.com': PUBLIC }, [])
    await expect(assertPublicHttpsUrl('https://example.com:8443/a.ics', d)).rejects.toThrow(SafeFetchError)
  })

  it.each([
    'https://127.0.0.1/a.ics',
    'https://[::1]/a.ics',
    'https://169.254.169.254/latest/meta-data/',
    'https://0x7f.1/a.ics',
    'https://2130706433/a.ics',
    'https://[::ffff:127.0.0.1]/a.ics',
  ])('rejects the literal private address %s', async (url) => {
    const { deps: d, lookup } = deps({}, [])
    await expect(assertPublicHttpsUrl(url, d)).rejects.toThrow(SafeFetchError)
    expect(lookup).not.toHaveBeenCalled()
  })

  it('rejects a hostname that resolves to a private address', async () => {
    const { deps: d } = deps({ 'evil.test': [{ address: '10.0.0.5', family: 4 }] }, [])
    await expect(assertPublicHttpsUrl('https://evil.test/a.ics', d)).rejects.toThrow(/not allowed|private/i)
  })

  it('rejects when any resolved address is private (mixed answers)', async () => {
    const { deps: d } = deps(
      { 'mixed.test': [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }] },
      [],
    )
    await expect(assertPublicHttpsUrl('https://mixed.test/a.ics', d)).rejects.toThrow(SafeFetchError)
  })

  it('rejects a hostname resolving to the metadata IPv6-mapped address', async () => {
    const { deps: d } = deps({ 'meta.test': [{ address: '::ffff:169.254.169.254', family: 6 }] }, [])
    await expect(assertPublicHttpsUrl('https://meta.test/a.ics', d)).rejects.toThrow(SafeFetchError)
  })

  it('rejects when DNS resolution fails', async () => {
    const { deps: d } = deps({}, [])
    await expect(assertPublicHttpsUrl('https://nope.test/a.ics', d)).rejects.toThrow(SafeFetchError)
  })

  it('accepts a public https URL and returns the address to pin', async () => {
    const { deps: d } = deps({ 'example.com': PUBLIC }, [])
    const target = await assertPublicHttpsUrl('https://example.com/a.ics', d)
    expect(target.address).toBe('93.184.216.34')
    expect(target.url.href).toBe('https://example.com/a.ics')
  })
})

describe('safeFetchText', () => {
  it('returns the body of a public https URL, connecting to the validated address', async () => {
    const { deps: d, request } = deps({ 'example.com': PUBLIC }, [{ status: 200, body: 'BEGIN:VCALENDAR' }])
    const res = await safeFetchText('https://example.com/a.ics', {}, d)
    expect(res).toMatchObject({ status: 200, body: 'BEGIN:VCALENDAR' })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][0]).toMatchObject({ address: '93.184.216.34', family: 4 })
  })

  it('never opens a connection to a private host', async () => {
    const { deps: d, request } = deps({ 'evil.test': [{ address: '192.168.0.10', family: 4 }] }, [])
    await expect(safeFetchText('https://evil.test/a.ics', {}, d)).rejects.toThrow(SafeFetchError)
    expect(request).not.toHaveBeenCalled()
  })

  it('follows a redirect to another public host and validates the new hop', async () => {
    const { deps: d, request } = deps(
      { 'a.test': PUBLIC, 'b.test': [{ address: '8.8.8.8', family: 4 }] },
      [{ status: 302, location: 'https://b.test/real.ics' }, { status: 200, body: 'OK' }],
    )
    const res = await safeFetchText('https://a.test/a.ics', {}, d)
    expect(res.body).toBe('OK')
    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls[1][0]).toMatchObject({ address: '8.8.8.8' })
  })

  it('resolves relative redirects against the current URL', async () => {
    const { deps: d, request } = deps({ 'a.test': PUBLIC }, [
      { status: 301, location: '/moved.ics' },
      { status: 200, body: 'OK' },
    ])
    await safeFetchText('https://a.test/a.ics', {}, d)
    expect((request.mock.calls[1][0] as { url: URL }).url.href).toBe('https://a.test/moved.ics')
  })

  it.each([
    ['http://a.test/x', 'downgrade to http'],
    ['https://127.0.0.1/x', 'loopback literal'],
    ['https://169.254.169.254/latest/meta-data/', 'metadata endpoint'],
    ['https://internal.test/x', 'hostname resolving to a private address'],
  ])('rejects a redirect to %s (%s) without requesting it', async (location) => {
    const { deps: d, request } = deps(
      { 'a.test': PUBLIC, 'internal.test': [{ address: '10.1.1.1', family: 4 }] },
      [{ status: 302, location }],
    )
    await expect(safeFetchText('https://a.test/a.ics', {}, d)).rejects.toThrow(SafeFetchError)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('allows at most 3 redirects', async () => {
    const hop = (n: number) => ({ status: 302, location: `https://a.test/${n}` })
    const ok = deps({ 'a.test': PUBLIC }, [hop(1), hop(2), hop(3), { status: 200, body: 'done' }])
    await expect(safeFetchText('https://a.test/0', {}, ok.deps)).resolves.toMatchObject({ body: 'done' })

    const tooMany = deps({ 'a.test': PUBLIC }, [hop(1), hop(2), hop(3), hop(4), { status: 200, body: 'x' }])
    await expect(safeFetchText('https://a.test/0', {}, tooMany.deps)).rejects.toThrow(/redirect/i)
    expect(tooMany.request).toHaveBeenCalledTimes(4)
  })

  it('treats a redirect without Location as an error', async () => {
    const { deps: d } = deps({ 'a.test': PUBLIC }, [{ status: 302, location: null }])
    await expect(safeFetchText('https://a.test/a.ics', {}, d)).rejects.toThrow(SafeFetchError)
  })

  it('passes the response size cap (2 MB by default) to the transport', async () => {
    const { deps: d, request } = deps({ 'a.test': PUBLIC }, [{ status: 200, body: 'x' }])
    await safeFetchText('https://a.test/a.ics', {}, d)
    expect(request.mock.calls[0][1]).toMatchObject({ maxBytes: 2 * 1024 * 1024 })
  })

  it('propagates the transport size-limit error', async () => {
    const { deps: d, request } = deps({ 'a.test': PUBLIC }, [])
    request.mockRejectedValueOnce(new SafeFetchError('Response exceeds the 2097152 byte limit.'))
    await expect(safeFetchText('https://a.test/a.ics', {}, d)).rejects.toThrow(/limit/)
  })
})
