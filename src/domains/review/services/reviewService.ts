import { db } from '@/shared/lib/db'
import { Role } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import type { ListReviewsQuery, PaginatedReviews, ReviewWithDetails } from '@/domains/review/types'

export type { ListReviewsQuery, PaginatedReviews, ReviewWithDetails }

/** A review as shown on the public home section: only what the guest wrote. */
export interface PublicReview {
  id: string
  guestName: string
  rating: number
  comment: string | null
  ownerReply: string | null
  source: string
  stayDate: Date | null
  checkIn: Date | null
}

const REVIEW_INCLUDE = {
  property: { select: { id: true, title: true } },
  booking: { select: { guestName: true, checkIn: true, checkOut: true } },
} satisfies Prisma.ReviewInclude

/** Only the guest's first name is shown publicly. */
function firstName(name: string): string {
  const [first] = name.trim().split(/\s+/)
  return first || name
}

/** Owner scope + property/source filters, shared by the list and the counters. */
function scopeWhere(query: ListReviewsQuery): Prisma.ReviewWhereInput {
  const where: Prisma.ReviewWhereInput = {}

  // Filter by owner's properties if role is OWNER
  if (query.role === Role.OWNER) {
    where.property = { ownerId: query.userId }
  }
  if (query.propertyId) {
    where.propertyId = query.propertyId
  }
  if (query.source && query.source !== 'all') {
    where.source = query.source
  }
  return where
}

function statusWhere(status: ListReviewsQuery['status']): Prisma.ReviewWhereInput {
  if (status === 'pending') return { isPublished: false, isRejected: false }
  if (status === 'approved') return { isPublished: true }
  if (status === 'rejected') return { isRejected: true }
  return {}
}

/**
 * One page of reviews plus counters over the whole scope (owner, property and
 * source filters, but not the status filter) so the stat cards never depend on
 * the page being shown.
 */
export async function listReviewsPaginated(
  query: ListReviewsQuery & { page: number; pageSize: number },
): Promise<PaginatedReviews> {
  try {
    const scope = scopeWhere(query)
    const [reviews, total, pending, approved, rejected] = await Promise.all([
      db.review.findMany({
        where: { ...scope, ...statusWhere(query.status) },
        include: REVIEW_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }) as unknown as Promise<ReviewWithDetails[]>,
      db.review.count({ where: scope }),
      db.review.count({ where: { ...scope, ...statusWhere('pending') } }),
      db.review.count({ where: { ...scope, ...statusWhere('approved') } }),
      db.review.count({ where: { ...scope, ...statusWhere('rejected') } }),
    ])

    const filteredTotal =
      query.status && query.status !== 'all'
        ? { pending, approved, rejected }[query.status]
        : total

    return {
      reviews,
      total: filteredTotal,
      page: query.page,
      pageSize: query.pageSize,
      stats: { total, pending, approved, rejected },
    }
  } catch (error) {
    console.error('[ReviewService/listReviewsPaginated]', error)
    throw error
  }
}

/**
 * Updates a review status or reply.
 * 
 * @param id - Review ID.
 * @param action - Action to perform: approve, reject, reply, toggle.
 * @param ownerReply - The reply text (required if action is 'reply').
 * @returns The updated review.
 */
export async function updateReview(
  id: string, 
  action: 'approve' | 'reject' | 'reply' | 'toggle', 
  ownerReply?: string
) {
  try {
    const review = await db.review.findUnique({
      where: { id },
    })

    if (!review) {
      throw new Error('Review not found')
    }

    switch (action) {
      case 'approve':
        return db.review.update({
          where: { id },
          data: { isPublished: true, isRejected: false },
        })
      case 'reject':
        return db.review.update({
          where: { id },
          data: { isPublished: false, isRejected: true },
        })
      case 'reply':
        return db.review.update({
          where: { id },
          data: { ownerReply },
        })
      case 'toggle':
        const newPublished = !review.isPublished
        return db.review.update({
          where: { id },
          data: { 
            isPublished: newPublished, 
            isRejected: false 
          },
        })
      default:
        throw new Error('Invalid action')
    }
  } catch (error) {
    console.error('[ReviewService/updateReview]', error)
    throw error
  }
}

/**
 * Published (approved, not rejected) reviews of one property, newest first.
 *
 * @param propertyId - Property whose reviews are shown.
 * @param take - Maximum number of reviews; null reads them all.
 * @returns The reviews, or [] when the query fails so the public section never breaks the page.
 */
export async function getPublishedReviewsForProperty(
  propertyId: string,
  take: number | null = 10,
): Promise<PublicReview[]> {
  try {
    const rows = await db.review.findMany({
      where: { propertyId, isPublished: true, isRejected: false },
      select: {
        id: true,
        guestName: true,
        rating: true,
        comment: true,
        ownerReply: true,
        source: true,
        stayDate: true,
        booking: { select: { checkIn: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: take ?? undefined,
    })
    return rows.map((row) => ({
      id: row.id,
      guestName: firstName(row.guestName),
      rating: row.rating,
      comment: row.comment,
      ownerReply: row.ownerReply,
      source: row.source,
      stayDate: row.stayDate,
      checkIn: row.booking?.checkIn ?? null,
    }))
  } catch (error) {
    console.error('[ReviewService/getPublishedReviewsForProperty]', error)
    return []
  }
}

/**
 * Manually imports an external review.
 * 
 * @param data - Review data.
 * @returns The created review.
 */
export async function importReview(data: {
  propertyId: string
  guestName: string
  rating: number
  comment: string
  source: 'AIRBNB' | 'BOOKING' | 'MANUAL'
  sourceUrl?: string
  stayDate?: Date
}) {
  try {
    return db.review.create({
      data: {
        propertyId: data.propertyId,
        guestName: data.guestName,
        rating: data.rating,
        comment: data.comment,
        source: data.source,
        sourceUrl: data.sourceUrl,
        stayDate: data.stayDate,
        isPublished: true,
        isRejected: false,
        bookingId: null,
      },
    })
  } catch (error) {
    console.error('[ReviewService/importReview]', error)
    throw error
  }
}
