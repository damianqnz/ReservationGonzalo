import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { resendEmailSchema } from '@/domains/notification/validations/notificationSchema'
import { resendGuestEmail } from '@/domains/notification/services/guestMessageService'
import { logError } from '@/shared/lib/logger'
import { invalid } from '@/shared/lib/apiResponse'

/**
 * POST /api/emails/resend
 * The host sends a booking confirmation, check-in reminder or review invitation again.
 * Auth: OWNER (own properties) or ADMIN.
 */
export async function POST(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = resendEmailSchema.safeParse(body)
  if (!result.success) {
    return invalid(result.error)
  }

  const { bookingId, kind } = result.data

  try {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: { property: { select: { ownerId: true } } },
    })
    if (!booking) {
      return NextResponse.json({ data: null, error: 'Booking not found.', code: 'NOT_FOUND' }, { status: 404 })
    }
    if (user.role === 'OWNER' && booking.property.ownerId !== user.id) {
      return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
    }

    const sent = await resendGuestEmail(bookingId, kind)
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
      { data: null, error: 'This email cannot be sent for this booking now.', code: sent.code },
      { status: sent.code === 'NOT_FOUND' ? 404 : 409 },
    )
  } catch (error) {
    logError('emails/resend/POST', error, { bookingId })
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
