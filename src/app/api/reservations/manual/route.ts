import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { createManualBooking } from '@/domains/booking/services/reservationService'
import { createNotification } from '@/domains/notification/services/notificationService'
import { NotificationType } from '@/generated/prisma/client'
import { createManualBookingSchema } from '@/domains/booking/validations/bookingSchema'

// ─── POST /api/reservations/manual ───────────────────────────────────────────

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

  const result = createManualBookingSchema.safeParse(body)
  if (!result.success) {
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const data = result.data

  try {
    const property = await db.property.findUnique({
      where:  { id: data.propertyId },
      select: { ownerId: true, title: true },
    })

    if (!property) {
      return NextResponse.json({ data: null, error: 'Property not found.' }, { status: 404 })
    }
    if (user.role === 'OWNER' && property.ownerId !== user.id) {
      return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
    }

    const booking = await createManualBooking({
      ...data,
      checkIn:  new Date(data.checkIn),
      checkOut: new Date(data.checkOut),
    })

    void createNotification({
      type:    NotificationType.BOOKING_CONFIRMED,
      title:   'Reserva manual criada',
      message: `Reserva manual para ${data.guestName} em ${property.title} (${booking.confirmationCode})`,
      data:    { bookingId: booking.id },
    }).catch((e) => console.error('[reservations/manual/POST notify]', e))

    return NextResponse.json({ data: booking, error: null }, { status: 201 })
  } catch (error) {
    console.error('[reservations/manual/POST]', error)

    if (error instanceof Error) {
      const msg = error.message
      if (msg.includes('disponibilidade')) {
        return NextResponse.json({ data: null, error: msg }, { status: 409 })
      }
      if (msg.includes('check-out')) {
        return NextResponse.json({ data: null, error: msg }, { status: 400 })
      }
    }

    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
