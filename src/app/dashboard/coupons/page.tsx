import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { getCouponsPage } from '@/domains/pricing/services/couponService'
import CouponsClient from '@/domains/pricing/components/CouponsClient'
import { getTranslations } from 'next-intl/server'
import { pageCount, parsePagination } from '@/app/api/dashboard/_lib/pagination'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'

const PAGE_SIZE = 20

export async function generateMetadata() {
  const t = await getTranslations('Dashboard.coupons')
  return { title: t('metadataTitle') }
}

interface PageProps {
  searchParams: Promise<{ page?: string }>
}

export default async function CouponsPage({ searchParams }: PageProps) {
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') redirect('/dashboard')

  const { page } = parsePagination(
    { page: (await searchParams).page },
    { defaultSize: PAGE_SIZE, maxSize: PAGE_SIZE },
  )
  const { coupons, total, stats } = await getCouponsPage(session.user, {
    page,
    pageSize: PAGE_SIZE,
  })

  // Serialize for client (Dates → ISO strings, Decimal → number)
  const serialized = coupons.map((c) => ({
    id: c.id,
    code: c.code,
    type: c.type,
    discountValue: Number(c.discountValue),
    description: c.description,
    maxUses: c.maxUses,
    minNights: c.minNights,
    minOrderAmount: c.minOrderAmount ? Number(c.minOrderAmount) : null,
    expiresAt: c.expiresAt?.toISOString() ?? null,
    isActive: c.isActive,
    currentUses: c.currentUses,
    createdAt: c.createdAt.toISOString(),
    totalDiscount: c.usages.reduce((sum, u) => sum + Number(u.discount), 0),
  }))

  return (
    <div className="min-w-0">
      <CouponsClient initialCoupons={serialized} stats={stats} />
      <div className="min-w-0 [&_nav]:flex-col [&_nav]:items-start [&_nav]:gap-2 [&_nav>div]:flex-wrap sm:[&_nav]:flex-row sm:[&_nav]:items-center">
        <PaginationLinks page={page} totalPages={pageCount(total, PAGE_SIZE)} total={total} />
      </div>
    </div>
  )
}
