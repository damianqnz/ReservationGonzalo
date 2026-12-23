import { logError } from '@/shared/lib/logger'
import type { NextRequest } from 'next/server'

let warnedUnknownOnce = false

/**
 * Best-effort client IP for rate limiting.
 *
 * The first `x-forwarded-for` entry is whatever the client sent, so it is never used:
 * each proxy appends the address it saw, which makes the LAST entry the one added by
 * the closest trusted hop. `x-real-ip` is only trusted on Vercel, which overwrites it;
 * elsewhere a client can set it freely.
 *
 * @returns the IP, or `'unknown'` when no usable header is present
 *
 * Trade-off (R3-001/R4-002): `'unknown'` collapses every anonymous client into one
 * shared rate-limit bucket. This is accepted — the deployment that yields no trusted
 * header offers no better identifier, and refusing those requests would take the
 * public site down — but it is no longer silent: the fallback is logged once per
 * process so a proxy misconfiguration (e.g. a CDN stripping both headers) shows up
 * in the logs.
 */
export function getClientIp(req: NextRequest): string {
  if (process.env.VERCEL) {
    const realIp = req.headers.get('x-real-ip')?.trim()
    if (realIp) return realIp
  }

  const hops = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean)

  if (hops.length > 0) return hops[hops.length - 1]

  if (!warnedUnknownOnce) {
    warnedUnknownOnce = true
    logError(
      'clientIp',
      'No trusted client-IP header available (no Vercel x-real-ip, empty x-forwarded-for): falling back to "unknown". All such clients share one rate-limit bucket.',
    )
  }
  return 'unknown'
}
