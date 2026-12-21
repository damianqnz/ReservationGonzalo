// Booking status → translation key + static badge classes.
// Classes are literal strings so Tailwind can see them (no `bg-${color}-50`).

export type BookingStatusLabelKey =
  | 'pending'
  | 'confirmed'
  | 'cancelled'
  | 'completed'
  | 'noShow'
  | 'checkedIn'

/** Client-only marker set optimistically after a successful check-in. */
export const CHECKED_IN_STATUS = 'checked_in'

const NEUTRAL = 'bg-text-main/10 text-text-main'

export const BOOKING_STATUS_BADGE: Record<string, { labelKey: BookingStatusLabelKey; cls: string }> = {
  PENDING:   { labelKey: 'pending',   cls: 'bg-amber-500/10 text-amber-400'     },
  CONFIRMED: { labelKey: 'confirmed', cls: 'bg-emerald-500/10 text-emerald-400' },
  CANCELLED: { labelKey: 'cancelled', cls: 'bg-red-500/10 text-red-400'         },
  COMPLETED: { labelKey: 'completed', cls: NEUTRAL                               },
  NO_SHOW:   { labelKey: 'noShow',    cls: NEUTRAL                               },
  [CHECKED_IN_STATUS]: { labelKey: 'checkedIn', cls: 'bg-primary/10 text-primary' },
}

/** Badge for a status; `labelKey` is null when the status is unknown (show it raw). */
export function bookingStatusBadge(status: string): { labelKey: BookingStatusLabelKey | null; cls: string } {
  return BOOKING_STATUS_BADGE[status] ?? { labelKey: null, cls: NEUTRAL }
}
