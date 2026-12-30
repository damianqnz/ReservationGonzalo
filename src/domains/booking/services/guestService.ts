import Stripe from 'stripe'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import type { GuestAccessDetails, GuestBooking } from '@/domains/booking/types'
import { accessRelease, type AccessRelease } from '@/domains/booking/lib/accessRelease'
import {
  GuestAccessConfigError,
  readGuestLinkBookingId,
  safeEqual,
  signGuestValue,
  verifyGuestLinkToken,
} from '@/domains/booking/services/guestLink'

export { GuestAccessConfigError }

/** Fields exposed to guests — never includes ownerId, owner data, paymentIntentId, ownerNotes */
const guestBookingSelect = {
  id: true,
  confirmationCode: true,
  guestName: true,
  guestEmail: true,
  guestCount: true,
  adults: true,
  children: true,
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
  expiresAt: true,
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
  return `${exp}.${signGuestValue('guest-access', code, exp).toString('base64url')}`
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
  return safeEqual(Buffer.from(sig, 'base64url'), signGuestValue('guest-access', code, exp))
}

/** The access cookie set once a lookup or a signed link has proved the caller may see `code`. */
export function guestAccessCookie(code: string) {
  return {
    name: guestAccessCookieName(code),
    value: createGuestAccessToken(code),
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: GUEST_ACCESS_MAX_AGE,
  }
}

/** The booking a signed email link opens, or null for anything invalid, expired or foreign. */
export async function openGuestLink(token: string | undefined, now = new Date()) {
  const id = readGuestLinkBookingId(token)
  if (!id) return null
  const booking = await db.booking.findUnique({
    where: { id },
    select: { id: true, confirmationCode: true, guestEmail: true },
  })
  return booking && verifyGuestLinkToken(booking, token, now.getTime()) ? booking : null
}

/**
 * Release state of the access details and, only when released, the property's current values.
 * The access columns are not even selected before that, so they cannot reach a page.
 */
export async function findGuestStayAccess(
  bookingId: string,
  now = new Date()
): Promise<{ release: AccessRelease; access: GuestAccessDetails | null } | null> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      status: true,
      paymentStatus: true,
      checkIn: true,
      checkOut: true,
      property: {
        select: {
          checkInTime: true,
          checkOutTime: true,
          accessAutoSend: true,
          accessSendHoursBefore: true,
        },
      },
      messages: {
        where: { kind: 'ACCESS_DETAILS', status: 'SENT' },
        select: { trigger: true },
      },
    },
  })
  if (!booking) return null

  const { property, messages, ...stay } = booking
  const release = accessRelease(
    {
      ...stay,
      checkInTime: property.checkInTime,
      checkOutTime: property.checkOutTime,
      autoSend: property.accessAutoSend,
      hoursBefore: property.accessSendHoursBefore,
      // An unpaid booking shows codes only when the host sent them
      sent: messages.some((message) => stay.paymentStatus === 'PAID' || message.trigger === 'MANUAL'),
    },
    now
  )
  if (!release.released) return { release, access: null }

  const row = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      property: {
        select: {
          accessCode: true,
          wifiName: true,
          wifiPassword: true,
          floor: true,
          accessInstructions: true,
          contactPhone: true,
        },
      },
    },
  })
  return { release, access: row?.property ?? null }
}

/** The property's contact phone of a booking the caller has already proved access to. */
export async function findContactPhone(bookingId: string): Promise<string | null> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: { property: { select: { contactPhone: true } } },
  })
  return booking?.property.contactPhone?.trim() || null
}

/** Constant-time comparison of two confirmation codes; an empty code never matches. */
export function confirmationCodesMatch(a: string, b: string): boolean {
  if (!a || !b) return false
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

function getStripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set')
  // Short timeout, no retries: a stalled Stripe must reach the fail-closed catch quickly
  return new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 5000, maxNetworkRetries: 0 })
}

/**
 * Finds the booking behind the post-payment redirect, only when the caller holds the
 * PaymentIntent's client secret: the id inside it is the one stored on that booking and
 * Stripe confirms (constant-time compare) that the secret is the one it issued. A bare
 * `payment_intent` id is guessable and is never proof; a missing or unreachable Stripe
 * fails closed.
 */
export async function findGuestBookingByPaymentProof(
  bookingId: string,
  proof: { paymentIntent?: string; clientSecret?: string }
): Promise<GuestBooking | null> {
  const { paymentIntent, clientSecret } = proof
  if (!clientSecret || !clientSecret.includes('_secret_')) return null
  const paymentIntentId = clientSecret.split('_secret_')[0]
  if (!paymentIntentId) return null
  if (paymentIntent && paymentIntent !== paymentIntentId) return null

  // Only a booking that owns this PaymentIntent is worth a Stripe call
  const booking = (await db.booking.findFirst({
    where: { id: bookingId, paymentIntentId },
    select: guestBookingSelect,
  })) as GuestBooking | null
  if (!booking) return null

  try {
    const intent = await getStripe().paymentIntents.retrieve(paymentIntentId)
    if (!intent.client_secret) return null
    return safeEqual(Buffer.from(intent.client_secret), Buffer.from(clientSecret)) ? booking : null
  } catch (error) {
    logError('guestService:verifyPaymentProof', error)
    return null
  }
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
 * a Stripe payment proof (`payment_intent_client_secret`, verified with Stripe) wins; otherwise a `code` together with the signed
 * access cookie issued by /api/checkout may match the same booking id. With neither
 * proof the result is null and the page shows its generic no-PII card.
 */
export async function findGuestBookingByConfirmationProof(
  bookingId: string,
  proof: { paymentIntent?: string; clientSecret?: string; code?: string; accessToken?: string },
  /** Called only when the Stripe proof matched: the one case that may mint a long-lived link */
  onPaymentProven?: () => void
): Promise<(GuestBooking & { expiresAt?: Date | null }) | null> {
  const byPayment = await findGuestBookingByPaymentProof(bookingId, {
    paymentIntent: proof.paymentIntent,
    clientSecret: proof.clientSecret,
  })
  if (byPayment) {
    onPaymentProven?.()
    return byPayment
  }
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
 * Never throws: a failed audit write is reported through logError and must not fail the lookup.
 */
export async function logGuestAccess(data: {
  email: string
  confirmationCode?: string
  bookingId: string
  ipAddress?: string
}): Promise<void> {
  try {
    await db.guestAccess.create({ data })
  } catch (error) {
    logError('guestService:logGuestAccess', error, { bookingId: data.bookingId })
  }
}

// ─── Checkout (pre-payment) ──────────────────────────────────────────────────

/** `an***@domain` — enough for the guest to recognise their address, not to reuse it. */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!domain) return email
  return `${local.slice(0, 2)}***@${domain}`
}

/** `Ana S.` — first name and the initial of the last one. */
export function maskGuestName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts[0]} ${Array.from(parts[parts.length - 1])[0]}.`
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
  adults: number | null
  children: number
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
  adults: true,
  children: true,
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
 * has not expired; anything else is null, exactly like an unknown id. Name and contact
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
    guestName: maskGuestName(booking.guestName),
    guestEmail: maskEmail(booking.guestEmail),
    guestPhone: booking.guestPhone ? maskPhone(booking.guestPhone) : null,
    guestCount: booking.guestCount,
    adults: booking.adults ?? null,
    children: booking.children ?? 0,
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
