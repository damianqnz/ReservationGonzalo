import type { NextRequest } from 'next/server'

/**
 * Best-effort client IP for rate limiting.
 *
 * The first `x-forwarded-for` entry is whatever the client sent, so it is never used:
 * each proxy appends the address it saw, which makes the LAST entry the one added by
 * the closest trusted hop. `x-real-ip` is only trusted on Vercel, which overwrites it;
 * elsewhere a client can set it freely.
 *
 * @returns the IP, or `'unknown'` when no usable header is present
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

  return hops.length > 0 ? hops[hops.length - 1] : 'unknown'
}
