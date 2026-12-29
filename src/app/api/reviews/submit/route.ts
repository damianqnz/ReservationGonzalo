import { NextRequest } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { fail, invalid, ok } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { submitGuestReviewSchema } from '@/domains/review/validations/reviewSchema'
import {
  ReviewInviteConfigError,
  submitGuestReview,
} from '@/domains/review/services/guestReviewService'

const INVALID_LINK = 'Review link is invalid or unavailable.'
const DUPLICATE_REVIEW = 'A review has already been submitted for this booking.'

/**
 * POST /api/reviews/submit
 * Public, token-authenticated guest review submission from the post-stay email.
 *
 * Body: { bookingId, token, rating, comment }
 * The review is stored unpublished for dashboard approval. Invalid token,
 * unknown booking and ineligible booking all answer the same generic 404.
 */
export async function POST(req: NextRequest) {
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
    const outcome = await submitGuestReview(result.data)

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
