import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { Role } from '@/generated/prisma/client'
import { updateReview } from '@/domains/review/services/reviewService'
import { db } from '@/shared/lib/db'
import { reviewActionSchema } from '@/domains/review/validations/reviewSchema'
import { invalid } from '@/shared/lib/apiResponse'

/**
 * PATCH /api/reviews/[id]
 * Updates a review (approve, reject, reply, toggle).
 *
 * Auth: OWNER or ADMIN
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response
    const { user } = guard

    const { id } = await params

    let body: unknown
    try {
      body = await req.json()
    } catch {
      return NextResponse.json({ data: null, error: 'Invalid JSON body' }, { status: 400 })
    }

    const result = reviewActionSchema.safeParse(body)
    if (!result.success) {
      return invalid(result.error)
    }

    const { action, ownerReply } = result.data

    if (action === 'reply' && !ownerReply) {
      return NextResponse.json({ data: null, error: 'Reply text is required' }, { status: 400 })
    }

    if (user.role === Role.OWNER) {
      const review = await db.review.findUnique({
        where: { id },
        include: { property: { select: { ownerId: true } } }
      })

      if (!review) {
        return NextResponse.json({ data: null, error: 'Review not found' }, { status: 404 })
      }

      if (review.property.ownerId !== user.id) {
        return NextResponse.json({ data: null, error: 'Forbidden' }, { status: 403 })
      }
    }

    const updatedReview = await updateReview(id, action, ownerReply)

    return NextResponse.json({ data: updatedReview, error: null })
  } catch (error) {
    console.error('[API/reviews/[id]/PATCH]', error)
    return NextResponse.json(
      { data: null, error: 'Internal Server Error' },
      { status: 500 }
    )
  }
}
