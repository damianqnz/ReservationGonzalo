/** Lifetime of the review-token cookie, in seconds (short-lived). */
export const REVIEW_TOKEN_MAX_AGE = 60 * 30

/** Cookie holding one booking's review token; only URL-safe booking id characters. */
export function reviewTokenCookieName(bookingId: string): string {
  return `rg_review_${bookingId.replace(/[^A-Za-z0-9_-]/g, '')}`
}
