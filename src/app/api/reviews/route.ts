import { NextRequest } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { fail, invalid, ok } from '@/shared/lib/apiResponse'
import { Role } from '@/generated/prisma/client'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { listReviewsPaginated } from '@/domains/review/services/reviewService'
import { listReviewsQuerySchema } from '@/domains/review/validations/reviewSchema'

/**
 * GET /api/reviews?page=&pageSize=&status=&source=&propertyId=
 * One page of reviews for the owner's properties (all properties for admins),
 * with the whole-scope counters: `{ reviews, total, page, pageSize, stats }`.
 *
 * Auth: OWNER or ADMIN
 */
export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  try {
    const { searchParams } = new URL(req.url)
    const rawParams = {
      propertyId: searchParams.get('propertyId') || undefined,
      status: searchParams.get('status') || 'all',
      source: searchParams.get('source') || 'all',
    }

    const result = listReviewsQuerySchema.safeParse(rawParams)
    if (!result.success) return invalid(result.error)

    const { page, pageSize } = parsePagination(
      { page: searchParams.get('page'), pageSize: searchParams.get('pageSize') },
      { defaultSize: 20, maxSize: 100 },
    )

    const data = await listReviewsPaginated({
      ...result.data,
      userId: user.id,
      role: user.role as Role,
      page,
      pageSize,
    })

    return ok(data)
  } catch (error) {
    console.error('[API/reviews/GET]', error)
    return fail('Internal Server Error', 500)
  }
}
