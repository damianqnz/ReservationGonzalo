/**
 * Confirmation-page URL. A paid booking carries the Stripe proof the page verifies:
 * the client secret, and the payment_intent id taken from inside that same secret
 * (they must match). A free booking has no secret, so the page shows its generic no-PII card.
 */
export function confirmationUrl(bookingId: string, clientSecret?: string | null): string {
  const base = `/confirmacion?bookingId=${encodeURIComponent(bookingId)}`
  if (!clientSecret) return base
  const paymentIntentId = clientSecret.split('_secret_')[0]
  return `${base}&payment_intent=${encodeURIComponent(paymentIntentId)}&payment_intent_client_secret=${encodeURIComponent(clientSecret)}`
}
