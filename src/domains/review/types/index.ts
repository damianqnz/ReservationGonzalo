import { Role, Review, Property, Booking } from '@/generated/prisma/client'

// ─── reviewService types ──────────────────────────────────────────────────────

export interface ListReviewsQuery {
  propertyId?: string
  status?: 'pending' | 'approved' | 'rejected' | 'all'
  source?: 'WEBSITE' | 'AIRBNB' | 'BOOKING' | 'MANUAL' | 'all'
  userId: string
  role: Role
}

export type ReviewWithDetails = Review & {
  property: Pick<Property, 'id' | 'title'>
  booking: Pick<Booking, 'guestName' | 'checkIn' | 'checkOut'> | null
}

export interface PaginatedReviews {
  reviews:  ReviewWithDetails[]
  /** Rows matching every filter (what the pager paginates over). */
  total:    number
  page:     number
  pageSize: number
  /** Counters over the owner/property/source scope, ignoring the status filter. */
  stats:    { total: number; pending: number; approved: number; rejected: number }
}
