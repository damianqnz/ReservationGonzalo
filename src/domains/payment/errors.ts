/**
 * Business-rule failures of the payment flow. They live outside `paymentService`
 * so routes can map them to an HTTP status without importing Stripe.
 */

/** Stripe's minimum chargeable amount for EUR. */
export const MIN_CHARGE_EUR = 0.5

/** A PaymentIntent of the booking already succeeded or is being processed: never create another. → 409 */
export class PaymentInProgressError extends Error {
  constructor() {
    super('Payment already in progress or completed')
    this.name = 'PaymentInProgressError'
  }
}

/** The final price is above 0 but under Stripe's minimum: it cannot be charged. → 400 */
export class BelowMinimumAmountError extends Error {
  constructor() {
    super(
      `The amount to pay is below the minimum of €${MIN_CHARGE_EUR.toFixed(2)}. Remove the coupon or contact us to complete this booking.`,
    )
    this.name = 'BelowMinimumAmountError'
  }
}
