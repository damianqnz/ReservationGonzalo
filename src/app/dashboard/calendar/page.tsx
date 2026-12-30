import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { BookingStatus, RoomType } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import CalendarClient from '@/domains/calendar/components/CalendarClient'
import { addDays, monthGrid, parseMonth, todayIn, toDay } from '@/domains/calendar/lib/calendarDays'
import type { CalendarBlockedDate, CalendarBooking, CalendarRoom } from '@/domains/calendar/types'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import { TIME_ZONE } from '@/i18n/config'

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{
    month?: string       // YYYY-MM
    propertyId?: string
    roomId?: string
  }>
}

export default async function CalendarPage({ searchParams }: PageProps) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const params = await searchParams
  const isAdmin = session.user.role === 'ADMIN'

  // ── Month range (six Monday-first weeks, as calendar days) ─────────────
  const today = todayIn(TIME_ZONE)
  const month = parseMonth(params.month, today.slice(0, 7))
  const grid = monthGrid(month)
  const rangeStart = new Date(`${grid[0]}T00:00:00Z`)
  const rangeEnd = new Date(`${grid[grid.length - 1]}T00:00:00Z`)
  const afterRange = new Date(`${addDays(grid[grid.length - 1], 1)}T00:00:00Z`)

  const propertyIdFilter = params.propertyId ?? ''
  const roomIdFilter = params.roomId ?? ''

  // ── Properties (role-based) ──────────────────────────────────────────────
  const properties = await db.property.findMany({
    where: isAdmin ? {} : { ownerId: session.user.id },
    select: { id: true, title: true, hasRooms: true },
    orderBy: { createdAt: 'asc' },
  })

  const propertyIds = properties.map((p) => p.id)
  // The URL filter only narrows the caller's own properties
  const activePropertyIds = propertyIdFilter
    ? propertyIds.filter((id) => id === propertyIdFilter)
    : propertyIds

  // ── Rooms of those properties (filter and block form) ────────────────────
  // (a property filter that is not the caller's own yields nothing)
  const rooms: CalendarRoom[] = await db.room.findMany({
    where: { propertyId: { in: activePropertyIds.length ? propertyIds : [] }, status: 'ACTIVE' },
    orderBy: { order: 'asc' },
    select: { id: true, name: true, propertyId: true },
  })

  if (propertyIds.length === 0) {
    return (
      <CalendarClient
        initialMonth={month}
        today={today}
        properties={[]}
        rooms={[]}
        bookings={[]}
        blockedDates={[]}
        propertyIdFilter={propertyIdFilter}
        roomIdFilter={roomIdFilter}
      />
    )
  }

  // ── Bookings in range ────────────────────────────────────────────────────
  const rawBookings = await db.booking.findMany({
    where: {
      propertyId: { in: activePropertyIds },
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CANCELLED] },
      checkIn: { lt: afterRange },
      // A departure on the first day of the grid is shown
      checkOut: { gte: rangeStart },
      ...(roomIdFilter ? { roomId: roomIdFilter } : {}),
    },
    select: {
      id: true,
      confirmationCode: true,
      guestName: true,
      guestEmail: true,
      guestPhone: true,
      guestCount: true,
      checkIn: true,
      checkOut: true,
      nights: true,
      totalPrice: true,
      discountAmount: true,
      status: true,
      propertyId: true,
      property: { select: { title: true } },
      room: { select: { id: true, name: true } },
    },
    orderBy: { checkIn: 'asc' },
  })

  // ── Blocked dates in range ────────────────────────────────────────────────
  // A selected room is also blocked by the whole apartment, and the whole
  // apartment by any of its rooms (same rule as availabilityService)
  const selectedRoom = roomIdFilter
    ? await db.room.findFirst({
        where: { id: roomIdFilter, propertyId: { in: activePropertyIds } },
        select: { type: true, propertyId: true },
      })
    : null
  let roomScope: Prisma.RoomWhereInput = { propertyId: { in: activePropertyIds } }
  if (roomIdFilter) {
    if (!selectedRoom) roomScope = { id: { in: [] } }
    else if (selectedRoom.type === RoomType.ENTIRE_PLACE) roomScope = { propertyId: selectedRoom.propertyId }
    else {
      roomScope = {
        propertyId: selectedRoom.propertyId,
        OR: [{ id: roomIdFilter }, { type: RoomType.ENTIRE_PLACE }],
      }
    }
  }

  const [propertyBlocked, roomBlocked] = await Promise.all([
    db.blockedDate.findMany({
      where: {
        propertyId: { in: activePropertyIds },
        date: { gte: rangeStart, lte: rangeEnd },
      },
      select: { id: true, date: true, reason: true, propertyId: true },
    }),
    db.roomBlockedDate.findMany({
      where: { room: roomScope, date: { gte: rangeStart, lte: rangeEnd } },
      select: { id: true, date: true, reason: true, roomId: true, room: { select: { name: true, propertyId: true } } },
    }),
  ])

  // ── Serialize ────────────────────────────────────────────────────────────
  const bookings: CalendarBooking[] = rawBookings.map((b) => ({
    id: b.id,
    confirmationCode: b.confirmationCode,
    guestName: b.guestName,
    guestEmail: b.guestEmail,
    guestPhone: b.guestPhone,
    guestCount: b.guestCount,
    checkIn: toDay(b.checkIn),
    checkOut: toDay(b.checkOut),
    nights: b.nights,
    totalPrice: getFinalPrice(b),
    status: b.status,
    propertyId: b.propertyId,
    propertyTitle: b.property.title,
    roomId: b.room?.id ?? null,
    roomName: b.room?.name ?? null,
  }))

  const blockedDates: CalendarBlockedDate[] = [
    ...propertyBlocked.map((d) => ({
      id: d.id,
      date: toDay(d.date),
      reason: d.reason,
      type: 'property' as const,
      propertyId: d.propertyId,
      roomId: null,
      roomName: null,
    })),
    ...roomBlocked.map((d) => ({
      id: d.id,
      date: toDay(d.date),
      reason: d.reason,
      type: 'room' as const,
      propertyId: d.room.propertyId,
      roomId: d.roomId,
      roomName: d.room.name,
    })),
  ]

  return (
    <CalendarClient
      initialMonth={month}
      today={today}
      properties={properties}
      rooms={rooms}
      bookings={bookings}
      blockedDates={blockedDates}
      propertyIdFilter={propertyIdFilter}
      roomIdFilter={roomIdFilter}
    />
  )
}
