/**
 * Single source of truth for what a guest actually pays (S4):
 * final price = totalPrice − discountAmount, never below zero, rounded to cents.
 *
 * Pure (no db import) so the Stripe amount, `/api/coupons/*`, emails, PDFs and
 * analytics can all use it.
 */
export function getFinalPrice(booking: {
  totalPrice: number
  discountAmount?: number | null
}): number {
  const cents = Math.round(booking.totalPrice * 100) - Math.round((booking.discountAmount ?? 0) * 100)
  return Math.max(0, cents) / 100
}

/** Converts a euro amount to the integer cents Stripe expects. */
export function toStripeAmount(price: number): number {
  return Math.round(price * 100)
}
