import { NextRequest, NextResponse } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { createCheckoutSession } from '@/domains/payment/services/paymentService'
import { BelowMinimumAmountError, PaymentInProgressError } from '@/domains/payment/errors'
import {
  GUEST_ACCESS_MAX_AGE,
  createGuestAccessToken,
  guestAccessCookieName,
} from '@/domains/booking/services/guestService'
import { createCheckoutSchema } from '@/domains/booking/validations/bookingSchema'
import { assertBookingsOpen, MaintenanceModeError } from '@/domains/settings/services/settingsService'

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
    console.error('[POST /api/checkout] maintenance check', error)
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
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { bookingId, successUrl, cancelUrl } = result.data

  try {
    const session = await createCheckoutSession(bookingId, successUrl, cancelUrl)

    if ('confirmedWithoutPayment' in session) {
      // Nothing to pay (100% coupon): the signed guest-access cookie is the proof the
      // confirmation page accepts instead of a Stripe payment_intent.
      const { bookingId: confirmedId, confirmationCode } = session
      const response = NextResponse.json({
        data: { confirmedWithoutPayment: true, bookingId: confirmedId, confirmationCode },
        error: null,
      })
      response.cookies.set({
        name: guestAccessCookieName(confirmationCode),
        value: createGuestAccessToken(confirmationCode),
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: GUEST_ACCESS_MAX_AGE,
      })
      return response
    }

    // createCheckoutSession already stored the PaymentIntent id on the booking
    const { clientSecret, paymentIntentId } = session
    return NextResponse.json({ data: { clientSecret, paymentIntentId }, error: null })
  } catch (error) {
    if (error instanceof PaymentInProgressError) {
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status: 409 })
    }
    if (error instanceof BelowMinimumAmountError) {
      return NextResponse.json({ data: null, error: error.message, code: error.code }, { status: 400 })
    }

    console.error('[POST /api/checkout]', error)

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
