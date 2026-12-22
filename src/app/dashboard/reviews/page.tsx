import { auth } from '@/shared/lib/auth'
import { redirect } from 'next/navigation'
import { listReviewsPaginated } from '@/domains/review/services/reviewService'
import { db } from '@/shared/lib/db'
import { Role } from '@/generated/prisma/client'
import ReviewsClient from '@/domains/review/components/ReviewsClient'
import { pageCount, parsePagination } from '@/app/api/dashboard/_lib/pagination'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'

const PAGE_SIZE = 10
const STATUSES = ['all', 'pending', 'approved', 'rejected'] as const
const SOURCES = ['all', 'WEBSITE', 'AIRBNB', 'BOOKING', 'MANUAL'] as const

interface PageProps {
  searchParams: Promise<{ page?: string; status?: string; propertyId?: string; source?: string }>
}

/**
 * Reviews management dashboard page.
 * Server component: the filters live in the URL and the list is paginated server-side.
 */
export default async function ReviewsPage({ searchParams }: PageProps) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const role = session.user.role as Role
  if (role !== Role.OWNER && role !== Role.ADMIN) redirect('/dashboard')

  const params = await searchParams
  const status = STATUSES.find((s) => s === params.status) ?? 'all'
  const source = SOURCES.find((s) => s === params.source) ?? 'all'
  const propertyId = params.propertyId || undefined
  const { page } = parsePagination({ page: params.page }, { defaultSize: PAGE_SIZE, maxSize: PAGE_SIZE })

  const { reviews, total, stats } = await listReviewsPaginated({
    userId: session.user.id,
    role,
    status,
    source,
    propertyId,
    page,
    pageSize: PAGE_SIZE,
  })

  // Fetch properties for filtering and import modal
  const properties = await db.property.findMany({
    where: role === Role.OWNER ? { ownerId: session.user.id } : {},
    select: { id: true, title: true },
    orderBy: { title: 'asc' },
  })

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      <ReviewsClient
        initialReviews={reviews}
        properties={properties}
        stats={stats}
        filters={{ status, source, propertyId: propertyId ?? 'all' }}
      />
      <PaginationLinks
        page={page}
        totalPages={pageCount(total, PAGE_SIZE)}
        total={total}
        params={{ status: status === 'all' ? undefined : status, source: source === 'all' ? undefined : source, propertyId }}
      />
    </div>
  )
}
