import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { Role } from '@/generated/prisma/client'
import { importReview } from '@/domains/review/services/reviewService'
import { db } from '@/shared/lib/db'
import { importReviewSchema } from '@/domains/review/validations/reviewSchema'
import { invalid } from '@/shared/lib/apiResponse'

/**
 * POST /api/reviews/import
 * Manually import a review from an external source or manual entry.
 *
 * Auth: OWNER or ADMIN
 */
export async function POST(req: NextRequest) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response
    const { user } = guard

    let body: unknown
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ data: null, error: 'Invalid JSON body' }, { status: 400 })
    }

    const result = importReviewSchema.safeParse(body)
    if (!result.success) {
      return invalid(result.error)
    }

    const { propertyId, stayDate, ...rest } = result.data

    if (user.role === Role.OWNER) {
      const property = await db.property.findUnique({
        where: { id: propertyId },
        select: { ownerId: true }
      })

      if (!property) {
        return NextResponse.json({ data: null, error: 'Property not found' }, { status: 404 })
      }

      if (property.ownerId !== user.id) {
        return NextResponse.json({ data: null, error: 'Forbidden' }, { status: 403 })
      }
    }

    const review = await importReview({
      propertyId,
      ...rest,
      stayDate: stayDate ? new Date(stayDate) : undefined,
    })

    return NextResponse.json({ data: review, error: null }, { status: 201 })
  } catch (error) {
    console.error('[API/reviews/import/POST]', error)
    return NextResponse.json(
      { data: null, error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}
