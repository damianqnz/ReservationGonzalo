import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/shared/lib/db'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import { createCheckoutSession } from '@/domains/payment/services/paymentService'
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
    const { clientSecret, paymentIntentId } = await createCheckoutSession(
      bookingId,
      successUrl,
      cancelUrl,
    )

    await db.booking.update({
      where: { id: bookingId },
      data: { paymentIntentId },
    })

    return NextResponse.json({ data: { clientSecret, paymentIntentId }, error: null })
  } catch (error) {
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
