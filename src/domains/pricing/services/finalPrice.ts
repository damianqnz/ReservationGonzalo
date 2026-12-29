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

/**
 * The accommodation part of a stored booking: its total minus the fees stored with it.
 * Coupons discount only this; cleaning fee and deposit are always charged in full (S7).
 */
export function getNightsTotal(booking: {
  totalPrice: number
  cleaningFee: number
  securityDeposit: number
}): number {
  const cents =
    Math.round(booking.totalPrice * 100) -
    Math.round(booking.cleaningFee * 100) -
    Math.round(booking.securityDeposit * 100)
  return Math.max(0, cents) / 100
}

/** Stripe's minimum chargeable amount for EUR, in integer cents. */
export const MIN_CHARGE_CENTS = 50

/**
 * True when the price is above zero but under Stripe's €0.50 minimum, so Stripe
 * cannot charge it. Compared in integer cents — never a float comparison, which
 * misrounds near the boundary (L14 R3-001).
 */
export function isBelowStripeMinimum(price: number): boolean {
  const cents = toStripeAmount(price)
  return cents > 0 && cents < MIN_CHARGE_CENTS
}

/** Converts a euro amount to the integer cents Stripe expects. */
export function toStripeAmount(price: number): number {
  return Math.round(price * 100)
}
