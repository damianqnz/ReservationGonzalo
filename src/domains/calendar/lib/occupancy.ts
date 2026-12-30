import type { CalendarBlockedDate, CalendarBooking, CalendarProperty, CalendarRoom } from '@/domains/calendar/types'

/**
 * The booking rule of availabilityService (which needs the database, so it cannot run here):
 * an event without a room takes every unit; a whole-house room is taken by any room; a
 * single room by itself or by the whole house. occupancy.test.ts pins the agreement.
 */
export function occupies(unit: CalendarRoom | null, eventRoomId: string | null, rooms: CalendarRoom[]): boolean {
  if (eventRoomId === null) return true
  if (!unit) return false
  if (unit.type === 'ENTIRE_PLACE' || unit.id === eventRoomId) return true
  return rooms.some((r) => r.id === eventRoomId && r.type === 'ENTIRE_PLACE')
}

type Property = Pick<CalendarProperty, 'id' | 'title' | 'hasRooms'>

/** What can be booked in a property: its active rooms, or itself (null). */
function units(property: Property, rooms: CalendarRoom[]): (CalendarRoom | null)[] {
  if (!property.hasRooms) return [null]
  return rooms.filter((r) => r.propertyId === property.id && r.status === 'ACTIVE')
}

/** The units of a property a guest could still book for that night. */
export function freeUnits(
  night: string,
  property: Property,
  rooms: CalendarRoom[],
  bookings: CalendarBooking[],
  blocked: CalendarBlockedDate[],
): (CalendarRoom | null)[] {
  const taken = [
    ...bookings.filter(
      (b) => b.status !== 'CANCELLED' && b.propertyId === property.id && b.checkIn <= night && b.checkOut > night,
    ),
    ...blocked.filter((b) => b.propertyId === property.id && b.date === night),
  ]
  return units(property, rooms).filter((unit) => !taken.some((e) => occupies(unit, e.roomId, rooms)))
}

export interface OccupancyScope {
  properties: Property[]
  rooms: CalendarRoom[]
  /** Set when the view shows one room only */
  roomId: string
}

export interface Occupancy {
  /** 'none': nothing in view can be booked at all */
  state: 'none' | 'free' | 'partial' | 'full'
  /** Names of what can still be booked */
  free: string[]
}

export function nightOccupancy(
  night: string,
  { properties, rooms, roomId }: OccupancyScope,
  bookings: CalendarBooking[],
  blocked: CalendarBlockedDate[],
): Occupancy {
  const inView = (unit: CalendarRoom | null) => !roomId || unit?.id === roomId
  const several = properties.length > 1
  let total = 0
  let available = 0
  const free: string[] = []
  for (const property of properties) {
    const all = units(property, rooms).filter(inView)
    const open = freeUnits(night, property, rooms, bookings, blocked).filter(inView)
    total += all.length
    available += open.length
    if (!open.length) continue
    const names = open.map((unit) => unit?.name ?? property.title)
    if (!several) free.push(...names)
    else if (open.length === all.length) free.push(property.title)
    else free.push(`${property.title}: ${names.join(', ')}`)
  }
  return { state: !total ? 'none' : !available ? 'full' : available === total ? 'free' : 'partial', free }
}

export function occupancyText(
  { state, free }: Occupancy,
  t: (key: string, values?: Record<string, string>) => string,
): string {
  return state === 'partial' ? t('occupancy.partial', { names: free.join(', ') }) : t(`occupancy.${state}`)
}
