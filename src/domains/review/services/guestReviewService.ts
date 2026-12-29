import { createHmac, timingSafeEqual } from 'node:crypto'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { BookingStatus } from '@/generated/prisma/client'

// ─── Signed review invitation link ────────────────────────────────────────────

/** The signing secret is not configured: review links can neither be issued nor verified. */
export class ReviewInviteConfigError extends Error {
  constructor() {
    super('AUTH_SECRET is required to sign review links')
    this.name = 'ReviewInviteConfigError'
  }
}

function reviewSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET
  if (!secret) throw new ReviewInviteConfigError()
  return secret
}

/**
 * Signs the booking id with the server auth secret under its own domain prefix,
 * so a token for another feature (e.g. guest access) can never be replayed here.
 */
export function createReviewInviteToken(bookingId: string): string {
  if (!bookingId) throw new Error('bookingId is required')
  return createHmac('sha256', reviewSecret())
    .update(`review-invite:${bookingId}`)
    .digest('base64url')
}

/** Constant-time verification that `token` is the invitation token for `bookingId`. */
export function verifyReviewInviteToken(bookingId: string, token: string | undefined | null): boolean {
  if (!bookingId || !token) return false
  const expected = Buffer.from(createReviewInviteToken(bookingId), 'utf8')
  const given = Buffer.from(token, 'utf8')
  return expected.length === given.length && timingSafeEqual(expected, given)
}

// ─── Invite context and submission ───────────────────────────────────────────

/** Only the guest's first name is exposed or stored on the review. */
export function guestFirstName(name: string): string {
  const [first] = name.trim().split(/\s+/)
  return first || name
}

function checkoutPassed(checkOut: Date, now: Date): boolean {
  return checkOut.getTime() < now.getTime()
}

const INVITE_BOOKING_SELECT = {
  id: true,
  propertyId: true,
  guestName: true,
  checkOut: true,
  status: true,
  property: { select: { title: true } },
  review: { select: { id: true } },
} as const

export interface ReviewInviteContext {
  bookingId: string
  firstName: string
  propertyTitle: string | null
  alreadyReviewed: boolean
}

/**
 * Booking context for the review page. Returns null for a forged/missing token,
 * an unknown booking, a cancelled booking or one whose checkout has not passed.
 */
export async function getReviewInviteContext(
  bookingId: string,
  token: string | undefined,
  now = new Date(),
): Promise<ReviewInviteContext | null> {
  if (!verifyReviewInviteToken(bookingId, token)) return null

  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: INVITE_BOOKING_SELECT,
  })
  if (!booking) return null
  if (booking.status === BookingStatus.CANCELLED) return null
  if (!checkoutPassed(booking.checkOut, now)) return null

  return {
    bookingId: booking.id,
    firstName: guestFirstName(booking.guestName),
    propertyTitle: booking.property?.title ?? null,
    alreadyReviewed: Boolean(booking.review),
  }
}

export type SubmitGuestReviewOutcome =
  | { status: 'created'; reviewId: string }
  | { status: 'invalid' }
  | { status: 'duplicate' }

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'P2002'
  )
}

/**
 * Stores an unpublished review for an eligible booking. The booking unique
 * constraint (`reviews_bookingId_key`) is the final guard against a concurrent
 * duplicate, mapped here to `duplicate` instead of a server error.
 */
export async function submitGuestReview(input: {
  bookingId: string
  token: string
  rating: number
  comment: string
  now?: Date
}): Promise<SubmitGuestReviewOutcome> {
  const { bookingId, token, rating, comment, now = new Date() } = input
  if (!verifyReviewInviteToken(bookingId, token)) return { status: 'invalid' }

  try {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: INVITE_BOOKING_SELECT,
    })
    if (!booking) return { status: 'invalid' }
    if (booking.status === BookingStatus.CANCELLED) return { status: 'invalid' }
    if (!checkoutPassed(booking.checkOut, now)) return { status: 'invalid' }
    if (booking.review) return { status: 'duplicate' }

    const review = await db.review.create({
      data: {
        propertyId: booking.propertyId,
        bookingId: booking.id,
        guestName: guestFirstName(booking.guestName),
        rating,
        comment: comment.trim(),
        isPublished: false,
        isRejected: false,
        source: 'WEBSITE',
      },
    })
    return { status: 'created', reviewId: review.id }
  } catch (error) {
    if (isUniqueConstraintError(error)) return { status: 'duplicate' }
    logError('ReviewService/submitGuestReview', error)
    throw error
  }
}
