import { NextRequest } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { fail, invalid, ok } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { submitGuestReviewSchema } from '@/domains/review/validations/reviewSchema'
import { reviewTokenCookieName } from '@/domains/review/lib/reviewTokenCookie'
import {
  ReviewInviteConfigError,
  submitGuestReview,
} from '@/domains/review/services/guestReviewService'

const INVALID_LINK = 'Review link is invalid or unavailable.'
const DUPLICATE_REVIEW = 'A review has already been submitted for this booking.'

function firstHeaderValue(value: string | null): string | null {
  const first = value?.split(',')[0]?.trim()
  return first ? first : null
}

function publicOrigin(req: NextRequest): string | null {
  const proto = firstHeaderValue(req.headers.get('x-forwarded-proto')) ?? req.nextUrl.protocol.replace(/:$/, '')
  const host =
    firstHeaderValue(req.headers.get('x-forwarded-host')) ??
    firstHeaderValue(req.headers.get('host')) ??
    req.nextUrl.host
  try {
    return new URL(`${proto}://${host}`).origin
  } catch {
    return null
  }
}

function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return true
  try {
    const expected = publicOrigin(req)
    return expected !== null && new URL(origin).origin === expected
  } catch {
    return false
  }
}

/**
 * POST /api/reviews/submit
 * Public, cookie-authenticated guest review submission from the post-stay email.
 *
 * Body: { bookingId, rating, comment }
 * The signed token comes from the booking-scoped HttpOnly cookie set by /review.
 * The review is stored unpublished for dashboard approval. Invalid token,
 * unknown booking and ineligible booking all answer the same generic 404.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return fail('Forbidden.', 403)
  const contentType = req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') return fail('Unsupported Media Type.', 415)

  if (!(await checkRateLimit(`review-submit:${getClientIp(req)}`, 5, 10 * 60 * 1000))) {
    return fail('Too many requests. Please try again later.', 429)
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return fail('Invalid JSON body.', 400)
  }

  const result = submitGuestReviewSchema.safeParse(body)
  if (!result.success) return invalid(result.error)

  try {
    const token = req.cookies.get(reviewTokenCookieName(result.data.bookingId))?.value ?? ''
    const outcome = await submitGuestReview({ ...result.data, token })

    if (outcome.status === 'invalid') return fail(INVALID_LINK, 404)
    if (outcome.status === 'duplicate') return fail(DUPLICATE_REVIEW, 409)

    return ok({ id: outcome.reviewId, isPublished: false }, 201)
  } catch (error) {
    logError('API/reviews/submit', error)
    if (error instanceof ReviewInviteConfigError) {
      return fail('Service temporarily unavailable.', 503)
    }
    return fail('Internal Server Error', 500)
  }
}
