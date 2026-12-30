// ─── Calendar / iCal types ────────────────────────────────────────────────────

export interface SyncResult {
  syncedDates: number
  source: string
  /** Events whose dates could not be read; when above 0 nothing was freed */
  unreadable: number
}

export interface CalendarBooking {
  id: string
  confirmationCode: string
  guestName: string
  guestEmail: string
  guestPhone: string | null
  guestCount: number
  checkIn: string // YYYY-MM-DD
  checkOut: string // YYYY-MM-DD
  nights: number
  totalPrice: number
  status: string
  propertyId: string
  propertyTitle: string
  roomId: string | null
  roomName: string | null
}

/** One blocked night. */
export interface CalendarBlockedDate {
  id: string
  date: string // YYYY-MM-DD
  reason: string | null
  type: 'property' | 'room'
  propertyId: string
  roomId: string | null
  roomName?: string | null
}

export interface CalendarProperty {
  id: string
  title: string
  hasRooms: boolean
}

export interface CalendarRoom {
  id: string
  name: string
  propertyId: string
  type: string
  status: string
}
