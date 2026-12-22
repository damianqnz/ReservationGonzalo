import { createHmac, timingSafeEqual } from 'node:crypto'
import { db } from '@/shared/lib/db'
import type { GuestBooking } from '@/domains/booking/types'

/** Fields exposed to guests — never includes ownerId, owner data, paymentIntentId, ownerNotes */
const guestBookingSelect = {
  id: true,
  confirmationCode: true,
  guestName: true,
  guestEmail: true,
  guestCount: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  pricePerNight: true,
  cleaningFee: true,
  securityDeposit: true,
  totalPrice: true,
  discountAmount: true,
  currency: true,
  status: true,
  paymentStatus: true,
  source: true,
  guestMessage: true,
  property: {
    select: {
      title: true,
      address: true,
      city: true,
      country: true,
      checkInTime: true,
      checkOutTime: true,
      cancellationPolicy: true,
      images: {
        where: { isCover: true },
        take: 1,
        select: { url: true, publicId: true, alt: true },
      },
    },
  },
  room: {
    select: { name: true, type: true },
  },
} as const

export type { GuestBooking }

// ─── Access proof ────────────────────────────────────────────────────────────

/** Lifetime of the guest access cookie, in seconds. */
export const GUEST_ACCESS_MAX_AGE = 60 * 60 * 2

function accessSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET is required to sign guest access tokens')
  return secret
}

function signAccess(code: string, exp: string): Buffer {
  return createHmac('sha256', accessSecret()).update(`guest-access:${code}:${exp}`).digest()
}

/** Cookie holding the access token of one booking (one cookie per code). */
export function guestAccessCookieName(code: string): string {
  return `rg_guest_${code.replace(/[^A-Za-z0-9_-]/g, '')}`
}

/**
 * Issues the proof set after a successful email + confirmation code lookup.
 * Format: `<expiry seconds>.<hmac(code, expiry)>`; it is only valid for that code.
 */
export function createGuestAccessToken(code: string, now = Date.now()): string {
  const exp = String(Math.floor(now / 1000) + GUEST_ACCESS_MAX_AGE)
  return `${exp}.${signAccess(code, exp).toString('base64url')}`
}

export function verifyGuestAccessToken(
  code: string,
  token: string | undefined,
  now = Date.now()
): boolean {
  if (!token) return false
  const [exp, sig, ...rest] = token.split('.')
  if (!exp || !sig || rest.length > 0 || !/^\d+$/.test(exp)) return false
  if (Number(exp) * 1000 < now) return false
  return safeEqual(Buffer.from(sig, 'base64url'), signAccess(code, exp))
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Constant-time comparison of two confirmation codes. */
export function confirmationCodesMatch(a: string, b: string): boolean {
  return safeEqual(Buffer.from(a), Buffer.from(b))
}

/**
 * Finds a booking by confirmation code, only when `token` proves that the caller
 * completed the email + code lookup for that code. A bare code never returns data.
 */
export async function findGuestBookingWithAccess(
  code: string,
  token: string | undefined
): Promise<GuestBooking | null> {
  if (!verifyGuestAccessToken(code, token)) return null
  return db.booking.findUnique({
    where: { confirmationCode: code },
    select: guestBookingSelect,
  }) as Promise<GuestBooking | null>
}

/**
 * Finds the booking behind the post-payment redirect, only when the Stripe
 * `payment_intent` (or the id inside `payment_intent_client_secret`) is the one
 * stored on that booking. A bare booking id never returns data.
 */
export async function findGuestBookingByPaymentProof(
  bookingId: string,
  proof: { paymentIntent?: string; clientSecret?: string }
): Promise<GuestBooking | null> {
  const paymentIntentId = proof.paymentIntent || proof.clientSecret?.split('_secret_')[0]
  if (!paymentIntentId) return null
  return db.booking.findFirst({
    where: { id: bookingId, paymentIntentId },
    select: guestBookingSelect,
  }) as Promise<GuestBooking | null>
}

/**
 * Finds the booking behind a post-checkout redirect when nothing was paid (100% coupon,
 * so there is no Stripe payment_intent): only when `token` is the signed access token for
 * `code` and that code belongs to `bookingId`.
 */
export async function findGuestBookingByAccessProof(
  bookingId: string,
  code: string | undefined,
  token: string | undefined
): Promise<GuestBooking | null> {
  if (!code) return null
  const booking = await findGuestBookingWithAccess(code, token)
  return booking && booking.id === bookingId ? booking : null
}

/**
 * Proof precedence of `/confirmacion`, as one node-testable function (L14 R3-007):
 * a Stripe payment proof (`payment_intent`, or the id inside
 * `payment_intent_client_secret`) wins; otherwise a `code` together with the signed
 * access cookie issued by /api/checkout may match the same booking id. With neither
 * proof the result is null and the page shows its generic no-PII card.
 */
export async function findGuestBookingByConfirmationProof(
  bookingId: string,
  proof: { paymentIntent?: string; clientSecret?: string; code?: string; accessToken?: string }
): Promise<GuestBooking | null> {
  const byPayment = await findGuestBookingByPaymentProof(bookingId, {
    paymentIntent: proof.paymentIntent,
    clientSecret: proof.clientSecret,
  })
  if (byPayment) return byPayment
  if (!proof.code) return null
  return findGuestBookingByAccessProof(bookingId, proof.code, proof.accessToken)
}

/**
 * Finds a booking by confirmation code, only when it belongs to the given email
 * (case-insensitive). The guest portal lookup needs both, so an email alone never
 * lists bookings.
 */
export async function findGuestBookingByEmailAndCode(
  email: string,
  code: string
): Promise<GuestBooking | null> {
  return db.booking.findFirst({
    where: {
      confirmationCode: code,
      guestEmail: { equals: email, mode: 'insensitive' },
    },
    select: guestBookingSelect,
  }) as Promise<GuestBooking | null>
}

/**
 * Finds a booking by internal ID.
 * Used for single-booking detail endpoints.
 */
export async function findGuestBookingById(
  id: string
): Promise<GuestBooking | null> {
  return db.booking.findUnique({
    where: { id },
    select: guestBookingSelect,
  }) as Promise<GuestBooking | null>
}

/**
 * Records a guest access event in the audit log.
 * Failures are non-fatal and only logged to console.
 */
export async function logGuestAccess(data: {
  email: string
  confirmationCode?: string
  bookingId: string
  ipAddress?: string
}): Promise<void> {
  await db.guestAccess
    .create({ data })
    .catch((err) => console.error('[GuestService] logGuestAccess failed', err))
}

// ─── Checkout (pre-payment) ──────────────────────────────────────────────────

/** `an***@domain` — enough for the guest to recognise their address, not to reuse it. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!domain) return email
  return `${local.slice(0, 2)}***@${domain}`
}

function maskPhone(phone: string): string {
  return phone.length <= 3 ? phone : `${'*'.repeat(phone.length - 3)}${phone.slice(-3)}`
}

export interface CheckoutBooking {
  id: string
  guestName: string
  guestEmail: string
  guestPhone: string | null
  guestCount: number
  checkIn: Date
  checkOut: Date
  nights: number
  pricePerNight: number
  cleaningFee: number
  securityDeposit: number
  totalPrice: number
  currency: string
  status: string
  paymentStatus: string
  expiresAt: Date
  room: { id: string } | null
  property: {
    id: string
    title: string
    slug: string
    city: string
    country: string
    cancellationPolicy: string
    images: { url: string; alt: string | null }[]
  } | null
}

const checkoutBookingSelect = {
  id: true,
  guestName: true,
  guestEmail: true,
  guestPhone: true,
  guestCount: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  pricePerNight: true,
  cleaningFee: true,
  securityDeposit: true,
  totalPrice: true,
  currency: true,
  status: true,
  paymentStatus: true,
  expiresAt: true,
  room: { select: { id: true } },
  property: {
    select: {
      id: true,
      title: true,
      slug: true,
      city: true,
      country: true,
      cancellationPolicy: true,
      images: { where: { isCover: true }, take: 1, select: { url: true, alt: true } },
    },
  },
} as const

/**
 * Booking summary for the checkout page. The unguessable booking id is the only
 * credential, so it works just while the booking is PENDING and its payment hold
 * has not expired; anything else is null, exactly like an unknown id. Contact
 * details come back masked.
 */
export async function findCheckoutBooking(
  id: string,
  now = new Date()
): Promise<CheckoutBooking | null> {
  const booking = await db.booking.findUnique({ where: { id }, select: checkoutBookingSelect })
  if (!booking || booking.status !== 'PENDING') return null
  if (!booking.expiresAt || booking.expiresAt.getTime() <= now.getTime()) return null

  return {
    id: booking.id,
    guestName: booking.guestName,
    guestEmail: maskEmail(booking.guestEmail),
    guestPhone: booking.guestPhone ? maskPhone(booking.guestPhone) : null,
    guestCount: booking.guestCount,
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    nights: booking.nights,
    pricePerNight: booking.pricePerNight,
    cleaningFee: booking.cleaningFee,
    securityDeposit: booking.securityDeposit,
    totalPrice: booking.totalPrice,
    currency: booking.currency,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    expiresAt: booking.expiresAt,
    room: booking.room ? { id: booking.room.id } : null,
    property: booking.property && {
      id: booking.property.id,
      title: booking.property.title,
      slug: booking.property.slug,
      city: booking.property.city,
      country: booking.property.country,
      cancellationPolicy: booking.property.cancellationPolicy,
      images: booking.property.images,
    },
  }
}
