import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { createCheckoutSession, TermsRequiredError } from '@/domains/payment/services/paymentService'
import {
  BelowMinimumAmountError,
  BookingNotPayableError,
  PaymentInProgressError,
} from '@/domains/payment/errors'
import { createCheckoutSchema } from '@/domains/booking/validations/bookingSchema'
import { assertBookingsOpen, MaintenanceModeError } from '@/domains/settings/services/settingsService'
import { invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'

// Room for the invoicing run after a free confirmation (paymentService, AFTER_RUN_BUDGET_MS)
export const maxDuration = 150

// ─── POST /api/checkout ───────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  if (!(await checkRateLimit(`checkout:${getClientIp(req)}`, 3, 10 * 60 * 1000))) {
    return NextResponse.json(
      { data: null, error: 'Too many requests. Please try again later.' },
      { status: 429 },
    )
  }

  try {
    await assertBookingsOpen()
  } catch (error) {
    if (error instanceof MaintenanceModeError) {
      return NextResponse.json({ data: null, error: error.message }, { status: 503 })
    }
    logError('checkout POST maintenance check', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = createCheckoutSchema.safeParse(body)
  if (!result.success) {
    return invalid(result.error)
  }

  const { bookingId, successUrl, cancelUrl, termsAccepted } = result.data

  try {
    const session = await createCheckoutSession(bookingId, successUrl, cancelUrl, termsAccepted === true)

    if ('confirmedWithoutPayment' in session) {
      // Nothing to pay (100% coupon): the booking is confirmed server-side and the
      // guest is notified by email. The caller supplied only a bookingId, so no
      // confirmation code or guest-access session may leave this endpoint.
      return NextResponse.json({
        data: { confirmedWithoutPayment: true, bookingId: session.bookingId },
        error: null,
      })
    }

    // createCheckoutSession already stored the PaymentIntent id on the booking
    const { clientSecret, paymentIntentId } = session
    return NextResponse.json({ data: { clientSecret, paymentIntentId }, error: null })
  } catch (error) {
    if (error instanceof TermsRequiredError) {
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status: 400 })
    }
    if (error instanceof PaymentInProgressError || error instanceof BookingNotPayableError) {
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status: 409 })
    }
    if (error instanceof BelowMinimumAmountError) {
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status: 400 })
    }

    logError('checkout POST', error, { bookingId })

    const message = error instanceof Error ? error.message : 'Unknown error'

    if (
      message.includes('not found') ||
      message.includes('Cannot create payment')
    ) {
      return NextResponse.json({ data: null, error: message }, { status: 400 })
    }

    return NextResponse.json(
      { data: null, error: 'Failed to create payment session.' },
      { status: 500 },
    )
  }
}
