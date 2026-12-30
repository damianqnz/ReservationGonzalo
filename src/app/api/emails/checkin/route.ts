import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { checkinReminderSchema } from '@/domains/notification/validations/notificationSchema'
import {
  sendAccessManually,
  type ManualRefusal,
} from '@/domains/notification/services/guestMessageService'
import { logError } from '@/shared/lib/logger'
import { invalid } from '@/shared/lib/apiResponse'

// ─── Route ────────────────────────────────────────────────────────────────────

const REFUSALS: Record<ManualRefusal, string> = {
  NOT_FOUND: 'Booking not found.',
  CANCELLED: 'This booking is cancelled.',
  REFUNDED: 'This booking was refunded.',
  PAST: 'This stay is over.',
  PENDING: 'This booking is not confirmed yet.',
  MISSING_DATA: 'The property has no access details to send.',
  UNPAID_CONFIRM_REQUIRED: 'This booking is not paid. Confirm to send the access details anyway.',
  IN_PROGRESS: 'The details are already being sent.',
  JUST_SENT: 'The details were sent a moment ago.',
  NOT_APPLICABLE: 'The details cannot be sent for this booking.',
}

/**
 * POST /api/emails/checkin
 * The host's send or resend of the access details.
 * Auth: OWNER (own properties) or ADMIN.
 */
export async function POST(req: NextRequest) {
  // Auth
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  // Validate body
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = checkinReminderSchema.safeParse(body)
  if (!result.success) {
    return invalid(result.error)
  }

  const { bookingId, confirmUnpaid = false } = result.data

  try {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: { property: { select: { ownerId: true } } },
    })
    if (!booking) {
      return NextResponse.json({ data: null, error: REFUSALS.NOT_FOUND, code: 'NOT_FOUND' }, { status: 404 })
    }
    if (user.role === 'OWNER' && booking.property.ownerId !== user.id) {
      return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
    }

    if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
      return NextResponse.json(
        {
          data: null,
          error: 'Email service not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL.',
          code: 'SEND_FAILED',
          reason: 'NOT_CONFIGURED',
        },
        { status: 503 },
      )
    }

    const sent = await sendAccessManually(bookingId, { confirmUnpaid })
    if (sent.ok) {
      return NextResponse.json({ data: { sent: true, sentAt: sent.sentAt.toISOString() }, error: null })
    }
    if (sent.code === 'SEND_FAILED') {
      return NextResponse.json(
        { data: null, error: 'Failed to send email.', code: sent.code, reason: sent.reason },
        { status: 502 },
      )
    }
    return NextResponse.json(
      { data: null, error: REFUSALS[sent.code], code: sent.code },
      { status: sent.code === 'NOT_FOUND' ? 404 : 409 },
    )
  } catch (error) {
    logError('emails/checkin/POST', error, { bookingId })
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
