import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { checkinReminderSchema } from '@/domains/notification/validations/notificationSchema'
import { sendCheckInInstructionsToGuest } from '@/domains/notification/services/emailService'
import { logError } from '@/shared/lib/logger'

// ─── Route ────────────────────────────────────────────────────────────────────

/**
 * POST /api/emails/checkin
 * Sends check-in instructions email to the guest through emailService (Resend).
 * Auth: OWNER or ADMIN required.
 */
export async function POST(req: NextRequest) {
  // Auth
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') {
    return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
  }

  // Validate body
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = checkinReminderSchema.safeParse(body)
  if (!result.success) {
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  // Fetch booking with property
  const booking = await db.booking.findUnique({
    where: { id: result.data.bookingId },
    select: {
      id:         true,
      guestName:  true,
      guestEmail: true,
      checkIn:    true,
      checkOut:   true,
      property: {
        select: {
          id:                 true,
          title:              true,
          ownerId:            true,
          accessCode:         true,
          wifiName:           true,
          wifiPassword:       true,
          floor:              true,
          accessInstructions: true,
          contactPhone:       true,
        },
      },
      room: { select: { name: true } },
    },
  })

  if (!booking) {
    return NextResponse.json({ data: null, error: 'Booking not found.' }, { status: 404 })
  }

  // OWNER: verify ownership
  if (session.user.role === 'OWNER' && booking.property.ownerId !== session.user.id) {
    return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
  }

  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
    return NextResponse.json(
      { data: null, error: 'Email service not configured. Set RESEND_API_KEY and RESEND_FROM_EMAIL.' },
      { status: 503 },
    )
  }

  const p = booking.property

  try {
    const result = await sendCheckInInstructionsToGuest({
      guestEmail: booking.guestEmail,
      data: {
        guestName:          booking.guestName,
        propertyTitle:      p.title,
        unitName:           booking.room?.name ?? p.title,
        checkIn:            booking.checkIn,
        checkOut:           booking.checkOut,
        accessCode:         p.accessCode,
        wifiName:           p.wifiName,
        wifiPassword:       p.wifiPassword,
        floor:              p.floor,
        accessInstructions: p.accessInstructions,
        contactPhone:       p.contactPhone,
      },
    })

    if (!result.success) {
      return NextResponse.json({ data: null, error: 'Failed to send email.' }, { status: 502 })
    }

    return NextResponse.json({ data: { sent: true }, error: null })
  } catch (error) {
    logError('emails/checkin/POST', error, { bookingId: booking.id })
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
