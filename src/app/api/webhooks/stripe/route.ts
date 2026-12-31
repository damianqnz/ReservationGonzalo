export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Room for the invoicing run after the answer (paymentService, AFTER_RUN_BUDGET_MS)
export const maxDuration = 150

import Stripe from 'stripe'
import { NextRequest } from 'next/server'
import { fail, ok } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { processStripeEvent } from '@/domains/payment/services/paymentService'

// ─── POST /api/webhooks/stripe ────────────────────────────────────────────────
//
// Security layers:
//   - Body read as raw text (never pre-parsed) for signature verification
//   - Invalid signature → 400 (not from Stripe, not retried)
//   - Internal processing error → 500 (the event id is not recorded, so Stripe's retry is processed)

export async function POST(request: NextRequest) {
  const body = await request.text()
  const signature = request.headers.get('stripe-signature') ?? ''

  // Step 1: Verify signature — invalid requests are rejected with 400
  let event: Stripe.Event
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    )
  } catch {
    // Signature mismatch or missing secret — not a valid Stripe request
    return fail('Invalid signature.', 400)
  }

  // Step 2: Process the verified event (at most once per event id) — errors return 500 so Stripe retries
  try {
    await processStripeEvent(event)
  } catch (error) {
    logError('webhooks/stripe', error, { eventType: event.type, eventId: event.id })
    return fail('Webhook processing failed.', 500)
  }

  return ok({ received: true })
}
