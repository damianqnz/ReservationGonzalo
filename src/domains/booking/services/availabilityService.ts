import {
  BookingStatus,
  PropertyStatus,
  RoomStatus,
  RoomType,
} from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { isDateOverlap, normalizeDate } from '@/shared/utils/date'

export const ACTIVE_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
]

const DAY_MS = 86_400_000

/** Prisma delegates needed by the availability rule (works with db or a transaction client). */
export type AvailabilityClient = Pick<
  Prisma.TransactionClient,
  'property' | 'room' | 'booking' | 'blockedDate' | 'roomBlockedDate'
>

interface SnapshotProperty {
  id: string
  status: PropertyStatus
  hasRooms: boolean
  maxGuests: number
  minNights: number
  maxNights: number
  childrenAllowed: boolean
}

interface SnapshotRoom {
  id: string
  type: RoomType
  status: RoomStatus
  maxGuests: number
}

interface SnapshotBooking {
  id: string
  roomId: string | null
  checkIn: Date
  checkOut: Date
  status: BookingStatus
}

interface SnapshotRoomBlock {
  roomId: string
  date: Date
}

interface AvailabilitySnapshot {
  property: SnapshotProperty | null
  rooms: SnapshotRoom[]
  bookings: SnapshotBooking[]
  propertyBlocks: Date[]
  roomBlocks: SnapshotRoomBlock[]
}

export interface AvailabilityUnit {
  /** null represents the single property-level unit of a property without rooms. */
  id: string | null
  type: RoomType | null
  maxGuests: number
  active: boolean
}

export type AvailabilityFailureReason =
  | 'property_not_found'
  | 'property_inactive'
  | 'room_required'
  | 'room_not_found'
  | 'room_inactive'
  | 'children_not_allowed'
  | 'invalid_range'
  | 'capacity'
  | 'min_nights'
  | 'max_nights'
  | 'unavailable'

export interface BookingAvailabilityDecision {
  available: boolean
  reason?: AvailabilityFailureReason
  /** Limit value relevant to the failure (maxGuests, minNights or maxNights). */
  limit?: number
  unit?: AvailabilityUnit
}

function overlaps(booking: SnapshotBooking, start: Date, end: Date): boolean {
  return isDateOverlap(
    normalizeDate(booking.checkIn),
    normalizeDate(booking.checkOut),
    start,
    end,
  )
}

function dateWithin(date: Date, start: Date, end: Date): boolean {
  const normalized = normalizeDate(date)
  return normalized.getTime() >= start.getTime() && normalized.getTime() < end.getTime()
}

async function loadSnapshot(
  client: AvailabilityClient,
  propertyId: string,
  range?: { start: Date; end: Date },
  includeEvents = true,
): Promise<AvailabilitySnapshot> {
  const property = await client.property.findUnique({
    where: { id: propertyId },
    select: {
      id: true,
      status: true,
      hasRooms: true,
      maxGuests: true,
      minNights: true,
      maxNights: true,
      childrenAllowed: true,
    },
  })

  if (!property) {
    return { property: null, rooms: [], bookings: [], propertyBlocks: [], roomBlocks: [] }
  }

  const dateFilter = range
    ? { checkIn: { lt: range.end }, checkOut: { gt: range.start } }
    : {}

  const [rooms, bookings, propertyBlocks, roomBlocks] = await Promise.all([
    client.room.findMany({
      where: { propertyId },
      select: { id: true, type: true, status: true, maxGuests: true },
    }),
    includeEvents
      ? client.booking.findMany({
          where: {
            propertyId,
            status: { in: ACTIVE_BOOKING_STATUSES },
            ...dateFilter,
          },
          select: { id: true, roomId: true, checkIn: true, checkOut: true, status: true },
        })
      : Promise.resolve([]),
    includeEvents
      ? client.blockedDate.findMany({
          where: {
            propertyId,
            ...(range ? { date: { gte: range.start, lt: range.end } } : {}),
          },
          select: { date: true },
        })
      : Promise.resolve([]),
    includeEvents
      ? client.roomBlockedDate.findMany({
          where: {
            room: { propertyId },
            ...(range ? { date: { gte: range.start, lt: range.end } } : {}),
          },
          select: { roomId: true, date: true },
        })
      : Promise.resolve([]),
  ])

  return {
    property,
    rooms,
    bookings,
    propertyBlocks: propertyBlocks.map((b) => b.date),
    roomBlocks,
  }
}

function wholeHouseRoomIds(snapshot: AvailabilitySnapshot): Set<string> {
  return new Set(
    snapshot.rooms
      .filter((room) => room.type === RoomType.ENTIRE_PLACE)
      .map((room) => room.id),
  )
}

/**
 * The single S2 source mapping: which bookings block a unit.
 * - Property-level bookings (roomId null) block every unit.
 * - The whole house (ENTIRE_PLACE) is blocked by any room booking (own or sibling).
 * - A regular room is blocked by its own booking and any whole-house booking; sibling
 *   room bookings do not block it.
 * - A property-level unit (property without rooms) is blocked by property-level bookings.
 */
function unitBlockingBookings(
  snapshot: AvailabilitySnapshot,
  unit: AvailabilityUnit,
): SnapshotBooking[] {
  const wholeIds = wholeHouseRoomIds(snapshot)
  return snapshot.bookings.filter((booking) => {
    if (booking.roomId === null) return true
    if (unit.id === null) return false
    if (unit.type === RoomType.ENTIRE_PLACE) return true
    return booking.roomId === unit.id || wholeIds.has(booking.roomId)
  })
}

/**
 * The single S2 source mapping: which room block rows block a unit.
 * - Any room block blocks the whole house (ENTIRE_PLACE).
 * - A regular room is blocked by its own block and a whole-house block; sibling blocks
 *   do not block it.
 * - Property-level units have no room blocks (property-level BlockedDate is separate).
 */
function unitBlockingRoomBlocks(
  snapshot: AvailabilitySnapshot,
  unit: AvailabilityUnit,
): SnapshotRoomBlock[] {
  if (unit.id === null) return []
  if (unit.type === RoomType.ENTIRE_PLACE) return snapshot.roomBlocks
  const wholeIds = wholeHouseRoomIds(snapshot)
  return snapshot.roomBlocks.filter(
    (block) => block.roomId === unit.id || wholeIds.has(block.roomId),
  )
}

function isUnitFreeForRange(
  snapshot: AvailabilitySnapshot,
  unit: AvailabilityUnit,
  start: Date,
  end: Date,
): boolean {
  if (snapshot.propertyBlocks.some((date) => dateWithin(date, start, end))) return false
  if (unitBlockingBookings(snapshot, unit).some((booking) => overlaps(booking, start, end))) {
    return false
  }
  if (
    unitBlockingRoomBlocks(snapshot, unit).some((block) =>
      dateWithin(block.date, start, end),
    )
  ) {
    return false
  }
  return true
}

function isUnitBlockedOnNight(
  snapshot: AvailabilitySnapshot,
  unit: AvailabilityUnit,
  night: Date,
): boolean {
  const next = new Date(night.getTime() + DAY_MS)
  return !isUnitFreeForRange(snapshot, unit, night, next)
}

function getUnitBlockingDates(snapshot: AvailabilitySnapshot, unit: AvailabilityUnit): Date[] {
  const dates = new Set<number>()

  const addDate = (d: Date) => dates.add(normalizeDate(d).getTime())

  for (const date of snapshot.propertyBlocks) addDate(date)

  for (const booking of unitBlockingBookings(snapshot, unit)) {
    const cursor = normalizeDate(booking.checkIn)
    const end = normalizeDate(booking.checkOut)
    while (cursor < end) {
      addDate(cursor)
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }
  }

  for (const block of unitBlockingRoomBlocks(snapshot, unit)) addDate(block.date)

  return Array.from(dates)
    .sort((a, b) => a - b)
    .map((time) => new Date(time))
}

function candidateUnits(snapshot: AvailabilitySnapshot): AvailabilityUnit[] {
  if (!snapshot.property) return []
  if (snapshot.property.hasRooms) {
    return snapshot.rooms
      .filter((room) => room.status === RoomStatus.ACTIVE)
      .map((room) => ({
        id: room.id,
        type: room.type,
        maxGuests: room.maxGuests,
        active: true,
      }))
  }
  return [
    {
      id: null,
      type: null,
      maxGuests: snapshot.property.maxGuests,
      active: true,
    },
  ]
}

function roomUnit(room: SnapshotRoom): AvailabilityUnit {
  return {
    id: room.id,
    type: room.type,
    maxGuests: room.maxGuests,
    active: room.status === RoomStatus.ACTIVE,
  }
}

function evaluateUnit(
  snapshot: AvailabilitySnapshot,
  unit: AvailabilityUnit,
  range: { start: Date; end: Date } | undefined,
  guests: number | undefined,
  children = 0,
): BookingAvailabilityDecision {
  const property = snapshot.property
  if (!property) return { available: false, reason: 'property_not_found', unit }
  if (property.status !== PropertyStatus.ACTIVE) {
    return { available: false, reason: 'property_inactive', unit }
  }
  if (!unit.active) return { available: false, reason: 'room_inactive', unit }
  if (children > 0 && !property.childrenAllowed) {
    return { available: false, reason: 'children_not_allowed', unit }
  }

  if (guests !== undefined && guests > unit.maxGuests) {
    return { available: false, reason: 'capacity', limit: unit.maxGuests, unit }
  }

  if (range) {
    const start = normalizeDate(range.start)
    const end = normalizeDate(range.end)
    const nights = Math.round((end.getTime() - start.getTime()) / DAY_MS)
    if (nights <= 0) return { available: false, reason: 'invalid_range', unit }

    const minNights = property.minNights ?? 1
    const maxNights = property.maxNights ?? Number.MAX_SAFE_INTEGER
    if (nights < minNights) {
      return { available: false, reason: 'min_nights', limit: minNights, unit }
    }
    if (nights > maxNights) {
      return { available: false, reason: 'max_nights', limit: maxNights, unit }
    }
    if (!isUnitFreeForRange(snapshot, unit, start, end)) {
      return { available: false, reason: 'unavailable', unit }
    }
  }

  return { available: true, unit }
}

/**
 * Evaluates the single offerability rule for every unit of an ACTIVE property.
 * Returns only the offerable units (capacity, min/max nights and free dates applied).
 * With no dates, only the unit capacity filter applies.
 */
export async function getOfferableUnits(
  client: AvailabilityClient,
  propertyId: string,
  checkIn?: Date | null,
  checkOut?: Date | null,
  guests?: number | null,
  children = 0,
): Promise<AvailabilityUnit[]> {
  const range =
    checkIn && checkOut
      ? { start: normalizeDate(checkIn), end: normalizeDate(checkOut) }
      : undefined
  const snapshot = await loadSnapshot(client, propertyId, range, Boolean(range))
  if (!snapshot.property) return []

  const guestCount = guests === null || guests === undefined ? undefined : guests
  return candidateUnits(snapshot)
    .map((unit) => evaluateUnit(snapshot, unit, range, guestCount, children))
    .filter((decision) => decision.available && decision.unit)
    .map((decision) => decision.unit as AvailabilityUnit)
}

/**
 * Evaluates the precise option chosen for a booking (S1/S2/S4), including:
 * property existence/status, required roomId on hasRooms properties, unit capacity,
 * min/max nights and date conflicts. Runs both on `db` and inside a transaction (`tx`).
 */
export async function evaluateBookingOption(
  client: AvailabilityClient,
  input: {
    propertyId: string
    roomId?: string | null
    checkIn: Date
    checkOut: Date
    guestCount: number
    children?: number
  },
): Promise<BookingAvailabilityDecision> {
  const start = normalizeDate(input.checkIn)
  const end = normalizeDate(input.checkOut)
  const range = { start, end }
  const snapshot = await loadSnapshot(client, input.propertyId, range, true)
  const property = snapshot.property

  if (!property) return { available: false, reason: 'property_not_found' }
  if (property.status !== PropertyStatus.ACTIVE) {
    return { available: false, reason: 'property_inactive' }
  }

  const children = input.children ?? 0

  if (input.roomId) {
    const room = snapshot.rooms.find((r) => r.id === input.roomId)
    if (!room) return { available: false, reason: 'room_not_found' }
    const unit = roomUnit(room)
    if (!unit.active) return { available: false, reason: 'room_inactive', unit }
    return evaluateUnit(snapshot, unit, range, input.guestCount, children)
  }

  if (property.hasRooms) return { available: false, reason: 'room_required' }

  const unit: AvailabilityUnit = {
    id: null,
    type: null,
    maxGuests: property.maxGuests,
    active: true,
  }
  return evaluateUnit(snapshot, unit, range, input.guestCount, children)
}

/**
 * Checks whether a property has at least one offerable ACTIVE unit for the given
 * date range and guest count (S1). A property without rooms is one property-level unit.
 */
export async function checkAvailability(
  propertyId: string,
  startDate: Date,
  endDate: Date,
  guestCount?: number,
  children = 0,
): Promise<boolean> {
  const units = await getOfferableUnits(
    db,
    propertyId,
    normalizeDate(startDate),
    normalizeDate(endDate),
    guestCount,
    children,
  )
  return units.length > 0
}

/**
 * Checks whether a specific ACTIVE room is offerable for the date range and guest count.
 */
export async function checkRoomAvailability(
  roomId: string,
  startDate: Date,
  endDate: Date,
  guestCount?: number,
  children = 0,
): Promise<boolean> {
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: { propertyId: true },
  })
  if (!room) return false

  const start = normalizeDate(startDate)
  const end = normalizeDate(endDate)
  const snapshot = await loadSnapshot(db, room.propertyId, { start, end }, true)
  if (!snapshot.property) return false

  const target = snapshot.rooms.find((r) => r.id === roomId)
  if (!target) return false
  const unit = roomUnit(target)
  return evaluateUnit(snapshot, unit, { start, end }, guestCount, children).available
}

/**
 * Returns all dates on which a room unit is unavailable under the same S2 rule.
 * Includes its own bookings/blocks, whole-house bookings/blocks and property-level
 * bookings/blocks; sibling room events do not block a regular room.
 */
export async function getUnavailableDatesForRoom(roomId: string): Promise<Date[]> {
  const room = await db.room.findUnique({
    where: { id: roomId },
    select: { propertyId: true },
  })
  if (!room) return []

  const snapshot = await loadSnapshot(db, room.propertyId, undefined, true)
  if (!snapshot.property) return []

  const target = snapshot.rooms.find((r) => r.id === roomId)
  if (!target) return []

  return getUnitBlockingDates(snapshot, {
    id: target.id,
    type: target.type,
    maxGuests: target.maxGuests,
    active: target.status === RoomStatus.ACTIVE,
  })
}

/**
 * Returns all dates on which the property is unavailable: dates where no ACTIVE unit
 * of the property is free. With rooms, a single room booking does not make the property
 * unavailable while another room is free; a whole-house booking or property-level event does.
 */
export async function getUnavailableDates(propertyId: string): Promise<Date[]> {
  const snapshot = await loadSnapshot(db, propertyId, undefined, true)
  if (!snapshot.property) return []

  const units = candidateUnits(snapshot)
  if (units.length === 0) return []

  const candidateTimes = new Set<number>()
  for (const unit of units) {
    for (const date of getUnitBlockingDates(snapshot, unit)) {
      candidateTimes.add(date.getTime())
    }
  }

  const blockedTimes = Array.from(candidateTimes)
    .filter((time) => {
      const night = new Date(time)
      return units.every((unit) => isUnitBlockedOnNight(snapshot, unit, night))
    })
    .sort((a, b) => a - b)

  return blockedTimes.map((time) => new Date(time))
}

export interface BlockingEvents {
  bookings: Array<{
    id: string
    checkIn: Date
    checkOut: Date
    status: BookingStatus
  }>
  blockedDates: Date[]
}

/**
 * Returns every booking and blocked date that blocks the target unit under the S2 rule.
 * With no roomId (property feed), it returns all events that can make the property or
 * whole house unavailable (all room and property events).
 */
export async function getBlockingEventsForICal(
  client: AvailabilityClient,
  propertyId: string,
  roomId?: string | null,
): Promise<BlockingEvents> {
  const snapshot = await loadSnapshot(client, propertyId, undefined, true)
  if (!snapshot.property) return { bookings: [], blockedDates: [] }

  const bookingMap = new Map<string, SnapshotBooking>()
  const blockedTimes = new Set<number>()

  const collectForUnit = (unit: AvailabilityUnit) => {
    for (const booking of unitBlockingBookings(snapshot, unit)) {
      bookingMap.set(booking.id, booking)
    }
    for (const block of unitBlockingRoomBlocks(snapshot, unit)) {
      blockedTimes.add(normalizeDate(block.date).getTime())
    }
  }

  if (roomId) {
    const target = snapshot.rooms.find((r) => r.id === roomId)
    if (!target) return { bookings: [], blockedDates: [] }
    collectForUnit(roomUnit(target))
  } else {
    // Property-level events always block; with rooms, every room can make the whole
    // house/property unavailable, so include every room unit (and property-level unit).
    collectForUnit({ id: null, type: null, maxGuests: snapshot.property.maxGuests, active: true })
    for (const room of snapshot.rooms) collectForUnit(roomUnit(room))
  }

  for (const date of snapshot.propertyBlocks) {
    blockedTimes.add(normalizeDate(date).getTime())
  }

  return {
    bookings: Array.from(bookingMap.values())
      .sort((a, b) => normalizeDate(a.checkIn).getTime() - normalizeDate(b.checkIn).getTime())
      .map(({ id, checkIn, checkOut, status }) => ({ id, checkIn, checkOut, status })),
    blockedDates: Array.from(blockedTimes)
      .sort((a, b) => a - b)
      .map((time) => new Date(time)),
  }
}
