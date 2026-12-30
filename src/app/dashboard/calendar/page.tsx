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
    month?: string | string[] // YYYY-MM
    propertyId?: string | string[]
    roomId?: string | string[]
  }>
}

/** A repeated URL parameter arrives as an array: the first value counts. */
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

export default async function CalendarPage({ searchParams }: PageProps) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const params = await searchParams
  const isAdmin = session.user.role === 'ADMIN'

  // ── Month range (six Monday-first weeks, as calendar days) ─────────────
  const today = todayIn(TIME_ZONE)
  const month = parseMonth(first(params.month), today.slice(0, 7))
  const grid = monthGrid(month)
  const rangeStart = new Date(`${grid[0]}T00:00:00Z`)
  const rangeEnd = new Date(`${grid[grid.length - 1]}T00:00:00Z`)
  const afterRange = new Date(`${addDays(grid[grid.length - 1], 1)}T00:00:00Z`)

  const propertyParam = first(params.propertyId) ?? ''

  // ── Properties (role-based) ──────────────────────────────────────────────
  const properties = await db.property.findMany({
    where: isAdmin ? {} : { ownerId: session.user.id },
    select: { id: true, title: true, hasRooms: true },
    orderBy: { createdAt: 'asc' },
  })

  const propertyIds = properties.map((p) => p.id)
  // The URL filter only narrows the caller's own properties
  const activePropertyIds = propertyParam
    ? propertyIds.filter((id) => id === propertyParam)
    : propertyIds

  // ── Rooms of those properties (filter, block form and the occupancy rule) ─
  // (a property filter that is not the caller's own yields nothing)
  const rooms: CalendarRoom[] = await db.room.findMany({
    where: { propertyId: { in: activePropertyIds.length ? propertyIds : [] } },
    orderBy: { order: 'asc' },
    select: { id: true, name: true, propertyId: true, type: true, status: true },
  })

  // A roomId that is not one of those rooms is ignored; alone, it names its property
  const roomParam = first(params.roomId) ?? ''
  const selectedRoom = rooms.find((r) => r.id === roomParam && activePropertyIds.includes(r.propertyId))
  const roomIdFilter = selectedRoom?.id ?? ''
  const propertyIdFilter = propertyParam || (selectedRoom?.propertyId ?? '')
  const viewPropertyIds = selectedRoom ? [selectedRoom.propertyId] : activePropertyIds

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

  // ── What occupies the view ───────────────────────────────────────────────
  // A selected room is also taken by the whole house and the whole house by any
  // of its rooms (same rule as availabilityService)
  const wholeHouse = { type: RoomType.ENTIRE_PLACE }
  const oneRoom = !!selectedRoom && selectedRoom.type !== RoomType.ENTIRE_PLACE

  // ── Bookings in range ────────────────────────────────────────────────────
  const rawBookings = await db.booking.findMany({
    where: {
      propertyId: { in: viewPropertyIds },
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.CANCELLED] },
      checkIn: { lt: afterRange },
      // A departure on the first day of the grid is shown
      checkOut: { gte: rangeStart },
      ...(oneRoom ? { OR: [{ roomId: roomIdFilter }, { roomId: null }, { room: wholeHouse }] } : {}),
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
  const roomScope: Prisma.RoomWhereInput = {
    propertyId: { in: viewPropertyIds },
    ...(oneRoom ? { OR: [{ id: roomIdFilter }, wholeHouse] } : {}),
  }

  const [propertyBlocked, roomBlocked] = await Promise.all([
    db.blockedDate.findMany({
      where: {
        propertyId: { in: viewPropertyIds },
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
