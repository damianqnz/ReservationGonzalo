import { createHmac, timingSafeEqual } from 'node:crypto'

/** The signing secret is not configured: guest access can neither be issued nor verified. */
export class GuestAccessConfigError extends Error {
  constructor() {
    super('AUTH_SECRET is required to sign guest access tokens')
    this.name = 'GuestAccessConfigError'
  }
}

/** HMAC of `<purpose>:<parts>`; each kind of token has its own purpose so none passes for another. */
export function signGuestValue(purpose: 'guest-access' | 'guest-link' | 'guest-booker', ...parts: string[]): Buffer {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!secret) throw new GuestAccessConfigError()
  return createHmac('sha256', secret).update([purpose, ...parts].join(':')).digest()
}

export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b)
}

export const bookerCookieName = (bookingId: string) => `rg_booker_${bookingId.replace(/[^A-Za-z0-9_-]/g, '')}`

const bookerProof = (bookingId: string) => signGuestValue('guest-booker', bookingId).toString('base64url')

/** Marks the browser that made a booking: only it may be handed the long-lived link after paying. */
export function bookerCookie(bookingId: string) {
  return {
    name: bookerCookieName(bookingId),
    value: bookerProof(bookingId),
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24,
  }
}

export function isBooker(bookingId: string, value: string | undefined): boolean {
  return !!value && safeEqual(Buffer.from(value), Buffer.from(bookerProof(bookingId)))
}

export const GUEST_LINK_DAYS_AFTER_CHECKOUT = 5

export interface GuestLinkBooking {
  id: string
  confirmationCode: string
  checkOut: Date
}

/** `<booking id>.<expiry seconds>.<hmac(id, code, expiry)>` — the code itself is not in the link. */
export function createGuestLinkToken({ id, confirmationCode, checkOut }: GuestLinkBooking): string {
  const exp = String(
    Math.floor(checkOut.getTime() / 1000) + GUEST_LINK_DAYS_AFTER_CHECKOUT * 24 * 60 * 60,
  )
  return `${id}.${exp}.${signGuestValue('guest-link', id, confirmationCode, exp).toString('base64url')}`
}

function parseToken(token: string | undefined) {
  const [id, exp, sig, ...rest] = token?.split('.') ?? []
  if (!id || !exp || !sig || rest.length > 0 || !/^\d+$/.test(exp)) return null
  return { id, exp, sig }
}

/** The booking the token claims to open; proves nothing until `verifyGuestLinkToken` accepts it. */
export function readGuestLinkBookingId(token: string | undefined): string | null {
  return parseToken(token)?.id ?? null
}

export function verifyGuestLinkToken(
  booking: Pick<GuestLinkBooking, 'id' | 'confirmationCode'>,
  token: string | undefined,
  now = Date.now(),
): boolean {
  const parsed = parseToken(token)
  if (!parsed || parsed.id !== booking.id || Number(parsed.exp) * 1000 < now) return false
  const expected = signGuestValue('guest-link', booking.id, booking.confirmationCode, parsed.exp)
  return safeEqual(Buffer.from(parsed.sig), Buffer.from(expected.toString('base64url')))
}

/** Route that trades the token for the access cookie and leaves it out of the address bar. */
export function guestAccessPath(booking: GuestLinkBooking): string {
  return `/api/guest/access?token=${createGuestLinkToken(booking)}`
}

export function guestAccessUrl(booking: GuestLinkBooking): string {
  return `${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}${guestAccessPath(booking)}`
}
