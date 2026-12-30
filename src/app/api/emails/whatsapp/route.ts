import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { whatsAppLinkSchema } from '@/domains/notification/validations/notificationSchema'
import { bookingLinkMessage } from '@/domains/notification/services/emailService'
import { canShareBookingLink } from '@/domains/booking/lib/accessStatus'
import { logError } from '@/shared/lib/logger'
import { invalid } from '@/shared/lib/apiResponse'

/**
 * GET /api/emails/whatsapp?bookingId=
 * The host's click: redirects to WhatsApp with the guest's signed booking link, so the link is
 * never part of a dashboard page. Auth: OWNER (own properties) or ADMIN.
 */
export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const result = whatsAppLinkSchema.safeParse({ bookingId: req.nextUrl.searchParams.get('bookingId') ?? '' })
  if (!result.success) {
    return invalid(result.error)
  }
  const { bookingId } = result.data

  try {
    const booking = await db.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        confirmationCode: true,
        status: true,
        paymentStatus: true,
        guestName: true,
        guestPhone: true,
        guestLocale: true,
        checkOut: true,
        property: { select: { ownerId: true, title: true } },
      },
    })
    if (!booking) {
      return NextResponse.json({ data: null, error: 'Booking not found.' }, { status: 404 })
    }
    if (user.role === 'OWNER' && booking.property.ownerId !== user.id) {
      return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
    }
    const phone = booking.guestPhone?.replace(/\D/g, '')
    if (!phone || !canShareBookingLink(booking, new Date())) {
      return NextResponse.json({ data: null, error: 'There is no booking link to share.' }, { status: 409 })
    }

    const text = encodeURIComponent(await bookingLinkMessage(booking))
    return new NextResponse(null, {
      status: 303,
      headers: {
        Location: `https://wa.me/${phone}?text=${text}`,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    })
  } catch (error) {
    logError('emails/whatsapp/GET', error, { bookingId })
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
