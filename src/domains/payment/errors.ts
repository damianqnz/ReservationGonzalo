/**
 * Business-rule failures of the payment flow. They live outside `paymentService`
 * so routes can map them to an HTTP status without importing Stripe.
 */

/** Stripe's minimum chargeable amount for EUR. */
export const MIN_CHARGE_EUR = 0.5

/**
 * Stable machine-readable codes sent next to `error` in checkout and coupon responses
 * (`{ data: null, error, code }`), so the client translates by code instead of by message.
 */
export type CheckoutErrorCode =
  | 'PAYMENT_IN_PROGRESS'
  | 'BELOW_MINIMUM'
  | 'COUPON_CONFLICT'
  | 'BOOKING_NOT_PAYABLE'
  | 'PAYMENT_UNVERIFIED'
  | 'PAYMENT_MISMATCH'

/** A PaymentIntent of the booking already succeeded or is being processed: never create another. → 409 */
export class PaymentInProgressError extends Error {
  readonly code = 'PAYMENT_IN_PROGRESS' satisfies CheckoutErrorCode
  constructor() {
    super('Payment already in progress or completed')
    this.name = 'PaymentInProgressError'
  }
}

/** The payment succeeded but cannot confirm the booking: only a full refund frees it. → 409 */
export class PaymentMismatchError extends Error {
  readonly code = 'PAYMENT_MISMATCH' satisfies CheckoutErrorCode
  constructor() {
    super('The payment does not match the booking. Refund it in Stripe and then cancel.')
    this.name = 'PaymentMismatchError'
  }
}

/** The final price is above 0 but under Stripe's minimum: it cannot be charged. → 400 */
export class BelowMinimumAmountError extends Error {
  readonly code = 'BELOW_MINIMUM' satisfies CheckoutErrorCode
  constructor() {
    super(
      `The amount to pay is below the minimum of €${MIN_CHARGE_EUR.toFixed(2)}. Remove the coupon or contact us to complete this booking.`,
    )
    this.name = 'BelowMinimumAmountError'
  }
}

/** The booking is expired, cancelled or already paid: no payment may start or resume. → 409 */
export class BookingNotPayableError extends Error {
  readonly code = 'BOOKING_NOT_PAYABLE' satisfies CheckoutErrorCode
  constructor(reason: string) {
    super(`Cannot create payment for ${reason}`)
    this.name = 'BookingNotPayableError'
  }
}

/** Stripe could not say whether the booking's payment is dead, so nothing may be cancelled. → 502 */
export class PaymentUnverifiedError extends Error {
  readonly code = 'PAYMENT_UNVERIFIED' satisfies CheckoutErrorCode
  constructor() {
    super('The payment of this booking could not be verified with Stripe. Nothing was changed; try again.')
    this.name = 'PaymentUnverifiedError'
  }
}
