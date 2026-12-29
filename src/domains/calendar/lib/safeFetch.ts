import { BlockList, isIP } from 'node:net'
import { lookup as dnsLookup } from 'node:dns/promises'
import { request as httpsRequest } from 'node:https'

// ─── SSRF-safe HTTP fetch for user-supplied iCal URLs ─────────────────────────
//
// Rules (S7):
//  - https only, default port, no embedded credentials
//  - the host is resolved and EVERY address must be public; the connection is
//    then pinned to the validated addresses, trying them in order (no second
//    DNS lookup → no rebinding, R4-2)
//  - redirects are followed manually, each hop re-validated, max 3; redirect
//    bodies are discarded and destroyed, never drained (R3-006)
//  - the response body is capped (2 MB by default)
//  - the whole fetch phase (all hops, connection, streaming) shares one total
//    deadline; the request is destroyed when it expires (R1-002)

export const MAX_REDIRECTS = 3
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 15_000

export type SafeFetchErrorCode = 'policy' | 'timeout' | 'size' | 'dns' | 'connect' | 'remote'

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode

  constructor(message: string, code: SafeFetchErrorCode = 'policy') {
    super(message)
    this.name = 'SafeFetchError'
    this.code = code
  }
}

/** The remote calendar answered with a non-2xx status. Transport, not policy. */
export class RemoteFeedError extends SafeFetchError {
  readonly remoteStatus: number

  constructor(remoteStatus: number) {
    super(`Remote calendar returned HTTP ${remoteStatus}.`, 'remote')
    this.name = 'RemoteFeedError'
    this.remoteStatus = remoteStatus
  }
}

/** The error's message with every URL removed, safe to log or return. */
export function redactUrls(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/\b(?:https?|webcal):\/\/[^\s"'`]+/gi, '[url]')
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
  addresses: ResolvedAddress[]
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
 * Races the DNS lookup against `msRemaining` of the total deadline. Rejects
 * with SafeFetchError code 'timeout' when the lookup alone exceeds it, so no
 * request is ever made with a stale budget (R1-002).
 */
function lookupWithinDeadline(
  lookup: (hostname: string) => Promise<ResolvedAddress[]>,
  hostname: string,
  msRemaining: number,
): Promise<ResolvedAddress[]> {
  return new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new SafeFetchError('Request timed out.', 'timeout'))
    }, msRemaining)
    lookup(hostname).then(
      (addresses) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(addresses)
      },
      (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * Validates `rawUrl` and resolves its host. Throws SafeFetchError unless the
 * URL is https, has no credentials/custom port, and every resolved address is
 * public. Returns every validated address, in order, for the pinned connection.
 *
 * When `deadlineMs` (absolute epoch ms) is given, the DNS lookup races the
 * total deadline and a lookup that exceeds it rejects with code 'timeout'
 * instead of the generic 'dns' failure.
 */
export async function assertPublicHttpsUrl(
  rawUrl: string,
  deps: Pick<SafeFetchDeps, 'lookup'> = defaultDeps,
  deadlineMs?: number,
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
    const remainingMs = deadlineMs === undefined ? Infinity : deadlineMs - Date.now()
    if (remainingMs <= 0) {
      throw new SafeFetchError('Request timed out.', 'timeout')
    }
    try {
      addresses =
        deadlineMs === undefined
          ? await deps.lookup(hostname)
          : await lookupWithinDeadline(deps.lookup, hostname, remainingMs)
    } catch (error) {
      if (error instanceof SafeFetchError) throw error // timeout keeps its code
      throw new SafeFetchError('Host could not be resolved.', 'dns')
    }
  }

  if (addresses.length === 0) {
    throw new SafeFetchError('Host could not be resolved.', 'dns')
  }
  if (!addresses.every((a) => isPublicAddress(a.address))) {
    throw new SafeFetchError('Host resolves to a private or reserved address, which is not allowed.')
  }

  return { url, addresses }
}

// ─── Fetch ────────────────────────────────────────────────────────────────────

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/**
 * GETs a user-supplied URL with SSRF protections. Returns the final
 * (non-redirect) response; callers decide what to do with non-2xx statuses.
 *
 * `timeoutMs` is a TOTAL deadline for the whole fetch phase — DNS, every
 * redirect hop and streaming included — not a per-request idle timeout.
 */
export async function safeFetchText(
  rawUrl: string,
  options: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number } = {},
  deps: SafeFetchDeps = defaultDeps,
): Promise<{ status: number; body: string; finalUrl: string }> {
  const maxBytes = options.maxBytes ?? MAX_RESPONSE_BYTES
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS

  const deadline = Date.now() + timeoutMs
  let current = rawUrl
  for (let hop = 0; ; hop++) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      throw new SafeFetchError('Request timed out.', 'timeout')
    }
    // The lookup runs against the same total deadline (R1-002): DNS time may
    // never push the request past it.
    const target = await assertPublicHttpsUrl(current, deps, deadline)
    // Recompute AFTER validation: the lookup consumed part of the budget.
    const remainingAfterLookup = deadline - Date.now()
    if (remainingAfterLookup <= 0) {
      throw new SafeFetchError('Request timed out.', 'timeout')
    }
    const res = await deps.request(target, { maxBytes, timeoutMs: remainingAfterLookup })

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

// ─── Transport: https request pinned to pre-validated addresses ───────────────

/** Connect failure before any response bytes: the next validated address may be tried. */
class ConnectFailedError extends Error {
  readonly underlying: unknown

  constructor(underlying: unknown) {
    super('Connection to the validated address failed.')
    this.name = 'ConnectFailedError'
    this.underlying = underlying
  }
}

function httpsPinnedRequest(
  target: SafeTarget,
  { maxBytes, timeoutMs }: { maxBytes: number; timeoutMs: number },
): Promise<RawResponse> {
  return (async () => {
    const deadline = Date.now() + timeoutMs
    let lastConnectError: unknown
    // Only validated addresses are ever connected to (R4-2). Dual-stack hosts
    // may refuse the first address (no IPv6 egress), so try them in order.
    for (const candidate of target.addresses) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw new SafeFetchError('Request timed out.', 'timeout')
      }
      try {
        return await pinnedAttempt(target, candidate, maxBytes, remaining)
      } catch (error) {
        if (error instanceof ConnectFailedError) {
          lastConnectError = error.underlying
          continue
        }
        throw error
      }
    }
    throw new SafeFetchError(
      `Could not connect to any address for ${target.url.hostname}: ${String(lastConnectError)}`,
      'connect',
    )
  })()
}

function pinnedAttempt(
  target: SafeTarget,
  candidate: ResolvedAddress,
  maxBytes: number,
  timeoutMs: number,
): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    let responded = false
    let finished = false

    const req = httpsRequest(
      {
        protocol: 'https:',
        hostname: target.url.hostname.replace(/^\[|\]$/g, ''), // TLS SNI + certificate check use the real host
        path: `${target.url.pathname}${target.url.search}`,
        method: 'GET',
        headers: { Accept: 'text/calendar, text/plain, */*', 'User-Agent': 'ReservationGonzalo-iCal-Sync' },
        timeout: timeoutMs,
        // Connect to the validated candidate instead of resolving again.
        lookup: (_host, lookupOptions, callback) => {
          if (lookupOptions.all) {
            callback(null, [{ address: candidate.address, family: candidate.family }])
          } else {
            callback(null, candidate.address, candidate.family)
          }
        },
      },
      (res) => {
        responded = true
        const status = res.statusCode ?? 0

        if (REDIRECT_STATUSES.has(status)) {
          // Discard and destroy the redirect body instead of draining it (R3-006).
          res.on('error', () => {})
          req.destroy()
          resolve({
            status,
            location: typeof res.headers.location === 'string' ? res.headers.location : null,
            body: '',
          })
          return
        }
        const declared = Number(res.headers['content-length'])
        if (Number.isFinite(declared) && declared > maxBytes) {
          req.destroy()
          reject(new SafeFetchError(`Response exceeds the ${maxBytes} byte limit.`, 'size'))
          return
        }

        const chunks: Buffer[] = []
        let received = 0
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          if (received > maxBytes) {
            req.destroy()
            reject(new SafeFetchError(`Response exceeds the ${maxBytes} byte limit.`, 'size'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          terminal()
          resolve({ status, location: null, body: Buffer.concat(chunks).toString('utf8') })
        })
        res.on('error', (error: unknown) => {
          terminal()
          reject(error)
        })
      },
    )

    // Total deadline for this attempt (R1-002): the socket idle timeout alone
    // never fires while a hostile feed keeps trickling bytes. The timer is
    // cleared on every terminal event and never destroys a finished request.
    const timer = setTimeout(() => {
      if (finished) return
      req.destroy(new SafeFetchError('Request timed out.', 'timeout'))
    }, timeoutMs)
    const terminal = () => {
      finished = true
      clearTimeout(timer)
    }

    req.on('timeout', () => {
      terminal()
      req.destroy(new SafeFetchError('Request timed out.', 'timeout'))
    })
    req.on('error', (error: unknown) => {
      terminal()
      if (error instanceof SafeFetchError) {
        // Self-inflicted (deadline destroy): a timeout is never retried.
        reject(error)
        return
      }
      if (!responded) {
        reject(new ConnectFailedError(error))
        return
      }
      reject(error)
    })
    req.on('close', terminal)
    req.end()
  })
}
