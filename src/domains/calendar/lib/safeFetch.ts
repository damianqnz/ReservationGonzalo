import { BlockList, isIP } from 'node:net'
import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpsRequest } from 'node:https'

// ─── SSRF-safe HTTP fetch for user-supplied iCal URLs ─────────────────────────
//
// Rules (S7):
//  - https only, default port, no embedded credentials
//  - the host is resolved and EVERY address must be public; the connection is
//    then pinned to the validated address (no second DNS lookup → no rebinding)
//  - redirects are followed manually, each hop re-validated, max 3
//  - the response body is capped (2 MB by default)

export const MAX_REDIRECTS = 3
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 15_000

export class SafeFetchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SafeFetchError'
  }
}

// ─── Address classification ───────────────────────────────────────────────────

const blocked = new BlockList()

const BLOCKED_V4: Array<[string, number]> = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, incl. cloud metadata 169.254.169.254
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
]
for (const [net, prefix] of BLOCKED_V4) blocked.addSubnet(net, prefix, 'ipv4')

// Ranges that embed an IPv4 address (NAT64, 6to4, IPv4-translated) are blocked
// wholesale rather than by their embedded address. IPv4-mapped addresses
// (::ffff:a.b.c.d) are judged by BlockList through their IPv4 part.
const BLOCKED_V6: Array<[string, number]> = [
  ['::', 128], // unspecified
  ['::1', 128], // loopback
  ['64:ff9b::', 96], // NAT64 (embeds an IPv4)
  ['100::', 64], // discard-only
  ['2001::', 32], // Teredo
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4 (embeds an IPv4)
  ['::ffff:0:0:0', 96], // IPv4-translated (SIIT, RFC 2765), embeds an IPv4
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local (deprecated)
  ['ff00::', 8], // multicast
]
for (const [net, prefix] of BLOCKED_V6) blocked.addSubnet(net, prefix, 'ipv6')

/**
 * True only for a syntactically valid IP that is publicly routable.
 * IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) are judged by their IPv4 part.
 */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 0) return false
  return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6')
}

// ─── URL validation ───────────────────────────────────────────────────────────

export interface ResolvedAddress {
  address: string
  family: number
}

export interface SafeTarget {
  url: URL
  address: string
  family: number
}

export interface RawResponse {
  status: number
  location: string | null
  body: string
}

export interface SafeFetchDeps {
  lookup: (hostname: string) => Promise<ResolvedAddress[]>
  request: (
    target: SafeTarget,
    options: { maxBytes: number; timeoutMs: number },
  ) => Promise<RawResponse>
}

const defaultDeps: SafeFetchDeps = {
  lookup: (hostname) => dnsLookup(hostname, { all: true, verbatim: true }),
  request: httpsPinnedRequest,
}

/**
 * Validates `rawUrl` and resolves its host. Throws SafeFetchError unless the
 * URL is https, has no credentials/custom port, and every resolved address is
 * public. Returns the address the connection must be pinned to.
 */
export async function assertPublicHttpsUrl(
  rawUrl: string,
  deps: Pick<SafeFetchDeps, 'lookup'> = defaultDeps,
): Promise<SafeTarget> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new SafeFetchError('Invalid URL.')
  }

  if (url.protocol !== 'https:') {
    throw new SafeFetchError('Only https:// URLs are allowed.')
  }
  if (url.username || url.password) {
    throw new SafeFetchError('URLs with credentials are not allowed.')
  }
  if (url.port) {
    throw new SafeFetchError('Custom ports are not allowed.')
  }

  // WHATWG URL normalises 0x7f.1 / 2130706433 to dotted quads; IPv6 keeps [].
  const hostname = url.hostname.replace(/^\[|\]$/g, '')

  let addresses: ResolvedAddress[]
  if (isIP(hostname) !== 0) {
    addresses = [{ address: hostname, family: isIP(hostname) }]
  } else {
    try {
      addresses = await deps.lookup(hostname)
    } catch {
      throw new SafeFetchError('Host could not be resolved.')
    }
  }

  if (addresses.length === 0) {
    throw new SafeFetchError('Host could not be resolved.')
  }
  if (!addresses.every((a) => isPublicAddress(a.address))) {
    throw new SafeFetchError('Host resolves to a private or reserved address, which is not allowed.')
  }

  return { url, address: addresses[0].address, family: addresses[0].family }
}

// ─── Fetch ────────────────────────────────────────────────────────────────────

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/**
 * GETs a user-supplied URL with SSRF protections. Returns the final
 * (non-redirect) response; callers decide what to do with non-2xx statuses.
 */
export async function safeFetchText(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {},
  deps: SafeFetchDeps = defaultDeps,
): Promise<{ status: number; body: string; finalUrl: string }> {
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS

  let current = rawUrl
  for (let hop = 0; ; hop++) {
    const target = await assertPublicHttpsUrl(current, deps)
    const res = await deps.request(target, { maxBytes, timeoutMs })

    if (!REDIRECT_STATUSES.has(res.status)) {
      return { status: res.status, body: res.body, finalUrl: target.url.href }
    }

    if (!res.location) {
      throw new SafeFetchError('Redirect response without a Location header.')
    }
    if (hop >= maxRedirects) {
      throw new SafeFetchError(`Too many redirects (max ${maxRedirects}).`)
    }
    try {
      current = new URL(res.location, target.url).href
    } catch {
      throw new SafeFetchError('Invalid redirect target.')
    }
  }
}

// ─── Transport: https request pinned to a pre-validated address ───────────────

function httpsPinnedRequest(
  target: SafeTarget,
  { maxBytes, timeoutMs }: { maxBytes: number; timeoutMs: number },
): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    const req = httpsRequest(
      {
        protocol: 'https:',
        hostname: target.url.hostname.replace(/^\[|\]$/g, ''), // TLS SNI + certificate check use the real host
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        headers: { Accept: 'text/calendar, text/plain, */*', 'User-Agent': 'ReservationGonzalo-iCal-Sync' },
        timeout: timeoutMs,
        // Connect to the address validated above instead of resolving again.
        lookup: (_host, lookupOptions, callback) => {
          if (lookupOptions.all) {
            callback(null, [{ address: target.address, family: target.family }])
          } else {
            callback(null, target.address, target.family)
          }
        },
      },
      (res) => {
        const status = res.statusCode ?? 0
        const location = typeof res.headers.location === 'string' ? res.headers.location : null

        if (REDIRECT_STATUSES.has(status)) {
          res.resume()
          resolve({ status, location, body: '' })
          return
        }

        const declared = Number(res.headers['content-length'])
        if (Number.isFinite(declared) && declared > maxBytes) {
          req.destroy()
          reject(new SafeFetchError(`Response exceeds the ${maxBytes} byte limit.`))
          return
        }

        const chunks: Buffer[] = []
        let received = 0
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          if (received > maxBytes) {
            req.destroy()
            reject(new SafeFetchError(`Response exceeds the ${maxBytes} byte limit.`))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => resolve({ status, location, body: Buffer.concat(chunks).toString('utf8') }))
        res.on('error', reject)
      },
    )

    req.on('timeout', () => {
      req.destroy()
      reject(new SafeFetchError('Request timed out.'))
    })
    req.on('error', reject)
    req.end()
  })
}
