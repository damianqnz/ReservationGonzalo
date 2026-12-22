import {
  SafeFetchError,
  assertPublicHttpsUrl,
  isPublicAddress,
  safeFetchText,
} from '../safeFetch'
import type { SafeFetchDeps } from '../safeFetch'
import { EventEmitter } from 'node:events'

jest.mock('node:https', () => ({ request: jest.fn() }))
jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }))
import { request as httpsRequest } from 'node:https'
import { lookup as dnsLookup } from 'node:dns/promises'

const mockHttpsRequest = httpsRequest as unknown as jest.Mock
const mockDnsLookup = dnsLookup as unknown as jest.Mock

// ── Fake https transport (only the real pinned transport touches node:https) ──

interface FakeReq extends EventEmitter {
  end: jest.Mock
  destroy: jest.Mock
  setTimeout: jest.Mock
}

interface FakeRes extends EventEmitter {
  statusCode: number
  headers: Record<string, string>
  resume: jest.Mock
  destroy: jest.Mock
}

function makeReq(): FakeReq {
  const req = new EventEmitter() as FakeReq
  req.end = jest.fn()
  req.setTimeout = jest.fn()
  req.destroy = jest.fn((error?: Error) => {
    // like node: destroying with an error emits 'error', then 'close'
    if (error) queueMicrotask(() => req.emit('error', error))
    else queueMicrotask(() => req.emit('close'))
  })
  return req
}

function makeRes(status: number, headers: Record<string, string> = {}): FakeRes {
  const res = new EventEmitter() as FakeRes
  res.statusCode = status
  res.headers = headers
  res.resume = jest.fn()
  res.destroy = jest.fn()
  return res
}

/** One attempt whose response callback fires asynchronously; optional body. */
function attemptOnce(res: FakeRes, body?: string): void {
  mockHttpsRequest.mockImplementationOnce((_opts: unknown, cb: (r: FakeRes) => void) => {
    const req = makeReq()
    queueMicrotask(() => {
      cb(res)
      if (body !== undefined) {
        res.emit('data', Buffer.from(body))
        res.emit('end')
      }
    })
    return req
  })
}

/** Fails the connection attempt before any response (ECONNREFUSED). */
function failConnectOnce(): void {
  mockHttpsRequest.mockImplementationOnce(() => {
    const req = makeReq()
    queueMicrotask(() => req.emit('error', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })))
    return req
  })
}

/** Reads the address a given https call was pinned to through its lookup hook. */
function pinnedAddress(call: unknown[]): string {
  const opts = call[0] as { lookup: (h: string, o: { all: boolean }, cb: (e: null, a: Array<{ address: string }>) => void) => void }
  let addr = ''
  opts.lookup('host', { all: true }, (_e, as) => { addr = as[0].address })
  return addr
}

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

beforeEach(() => {
  mockHttpsRequest.mockReset()
  mockDnsLookup.mockReset()
})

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

  it('accepts a public https URL and returns every validated address to pin', async () => {
    const { deps: d } = deps({ 'example.com': PUBLIC }, [])
    const target = await assertPublicHttpsUrl('https://example.com/a.ics', d)
    expect(target.addresses).toEqual([{ address: '93.184.216.34', family: 4 }])
    expect(target.url.href).toBe('https://example.com/a.ics')
  })
})

describe('safeFetchText', () => {
  it('returns the body of a public https URL, connecting to the validated address', async () => {
    const { deps: d, request } = deps({ 'example.com': PUBLIC }, [{ status: 200, body: 'BEGIN:VCALENDAR' }])
    const res = await safeFetchText('https://example.com/a.ics', {}, d)
    expect(res).toMatchObject({ status: 200, body: 'BEGIN:VCALENDAR' })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][0]).toMatchObject({ addresses: [{ address: '93.184.216.34', family: 4 }] })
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
    expect(request.mock.calls[1][0]).toMatchObject({ addresses: [{ address: '8.8.8.8', family: 4 }] })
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
    request.mockRejectedValueOnce(new SafeFetchError('Response exceeds the 2097152 byte limit.', 'size'))
    await expect(safeFetchText('https://a.test/a.ics', {}, d)).rejects.toThrow(/limit/)
  })

  it('applies one total deadline across all redirects and passes the remaining budget to each hop (R1-002)', async () => {
    const { deps: d, request } = deps({ 'a.test': PUBLIC }, [])
    request.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 60))
      return { status: 302, location: 'https://a.test/next', body: '' }
    })

    await expect(safeFetchText('https://a.test/0', { timeoutMs: 100 }, d)).rejects.toThrow(SafeFetchError)

    expect(request).toHaveBeenCalledTimes(2)
    const first = (request.mock.calls[0][1] as { timeoutMs: number }).timeoutMs
    const second = (request.mock.calls[1][1] as { timeoutMs: number }).timeoutMs
    expect(first).toBeLessThanOrEqual(100)
    expect(second).toBeLessThan(first)
  })

  it('does not open another hop once the total deadline is spent (R1-002)', async () => {
    const { deps: d, request } = deps({ 'a.test': PUBLIC }, [])
    request.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 60))
      return { status: 302, location: 'https://a.test/next', body: '' }
    })

    await expect(safeFetchText('https://a.test/0', { timeoutMs: 100 }, d)).rejects.toThrow(/timed out/i)
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('rejects with timeout when DNS alone exceeds the total deadline (R1-002)', async () => {
    const lookup = jest.fn(async () => { await new Promise((r) => setTimeout(r, 120)); return [{ address: '93.184.216.34', family: 4 }] })
    const request = jest.fn(async () => ({ status: 200, location: null, body: 'OK' }))
    await expect(safeFetchText('https://slow-dns.test/a.ics', { timeoutMs: 60 }, { lookup, request })).rejects.toMatchObject({ code: 'timeout' })
    expect(request).not.toHaveBeenCalled()
  })

  it('rejects with timeout when DNS is slow on a later redirect hop (R1-002)', async () => {
    const lookup = jest.fn()
      .mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }])
      .mockImplementationOnce(async () => {
        await new Promise((r) => setTimeout(r, 120))
        return [{ address: '8.8.8.8', family: 4 }]
      })
    const request = jest.fn(async () => ({ status: 302, location: 'https://b.test/real.ics', body: '' }))
    await expect(
      safeFetchText('https://a.test/a.ics', { timeoutMs: 60 }, { lookup, request }),
    ).rejects.toMatchObject({ code: 'timeout' })
    expect(request).toHaveBeenCalledTimes(1)
  })

  // ── Real pinned transport (fake node:https): deadline, redirect, fallback ──

  describe('pinned transport', () => {
    it('destroys the request when the total deadline expires while the body is still streaming (R1-002)', async () => {
      mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
      const res = makeRes(200)
      attemptOnce(res) // body never ends

      await expect(safeFetchText('https://example.com/a.ics', { timeoutMs: 50 })).rejects.toThrow(/timed out/i)
    })

    it('destroys redirect responses (and their request) instead of draining the body (R3-006)', async () => {
      mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
      const redirect = makeRes(302, { location: 'https://example.com/real.ics' })
      attemptOnce(redirect)
      attemptOnce(makeRes(200), 'OK')

      const out = await safeFetchText('https://example.com/a.ics', { timeoutMs: 5000 })
      expect(out.body).toBe('OK')
      expect(redirect.resume).not.toHaveBeenCalled()
      expect((mockHttpsRequest.mock.results[0].value as FakeReq).destroy).toHaveBeenCalled()
    })

    it('tries the remaining validated addresses in order when the first fails to connect (R4-2)', async () => {
      mockDnsLookup.mockResolvedValue([
        { address: '93.184.216.34', family: 4 },
        { address: '8.8.8.8', family: 4 },
      ])
      failConnectOnce()
      attemptOnce(makeRes(200), 'OK')

      const out = await safeFetchText('https://example.com/a.ics', { timeoutMs: 5000 })
      expect(out.body).toBe('OK')
      expect(mockHttpsRequest).toHaveBeenCalledTimes(2)
      expect(pinnedAddress(mockHttpsRequest.mock.calls[0])).toBe('93.184.216.34')
      expect(pinnedAddress(mockHttpsRequest.mock.calls[1])).toBe('8.8.8.8')
    })

    it('fails after trying every validated address and never an unvalidated one (R4-2)', async () => {
      mockDnsLookup.mockResolvedValue([
        { address: '93.184.216.34', family: 4 },
        { address: '8.8.8.8', family: 4 },
      ])
      failConnectOnce()
      failConnectOnce()

      await expect(safeFetchText('https://example.com/a.ics', { timeoutMs: 5000 })).rejects.toThrow(SafeFetchError)
      expect(mockHttpsRequest).toHaveBeenCalledTimes(2)
    })

    it('leaves no deadline timer pending after a successful fetch (R1-002)', async () => {
      // Keep queueMicrotask real so the fake transport still delivers; only
      // setTimeout/clearTimeout/Date are faked.
      jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
      try {
        mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
        attemptOnce(makeRes(200), 'OK')

        await expect(safeFetchText('https://example.com/a.ics', { timeoutMs: 5000 })).resolves.toMatchObject({ body: 'OK' })
        expect(jest.getTimerCount()).toBe(0)
      } finally {
        jest.useRealTimers()
      }
    })

    it('does not retry after the response has started (mid-stream size abort)', async () => {
      mockDnsLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
      const res = makeRes(200)
      mockHttpsRequest.mockImplementationOnce((_opts: unknown, cb: (r: FakeRes) => void) => {
        const req = makeReq()
        queueMicrotask(() => {
          cb(res)
          res.emit('data', Buffer.alloc(3 * 1024 * 1024, 120))
        })
        return req
      })

      await expect(safeFetchText('https://example.com/a.ics', { timeoutMs: 5000 })).rejects.toThrow(/limit/)
      expect(mockHttpsRequest).toHaveBeenCalledTimes(1)
    })
  })
})
