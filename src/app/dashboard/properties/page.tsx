import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { BookingStatus, PropertyStatus } from '@/generated/prisma/client'
import Link from 'next/link'
import PropertyManageButton from '@/domains/property/components/PropertyManageButton'
import DeletePropertyButton from '@/domains/property/components/DeletePropertyButton'
import { getLocale, getTranslations } from 'next-intl/server'
import { resolveLocale, type Locale } from '@/i18n/config'
import { pageCount, parsePagination } from '@/app/api/dashboard/_lib/pagination'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(amount)
}

const STATUS_BADGE: Record<string, { key: 'active' | 'draft' | 'inactive' | 'archived'; bg: string; text: string }> = {
  ACTIVE:   { key: 'active',   bg: 'bg-emerald-500/10', text: 'text-emerald-400' },
  DRAFT:    { key: 'draft',    bg: 'bg-wash',  text: 'text-text-main'   },
  INACTIVE: { key: 'inactive', bg: 'bg-amber-500/10',   text: 'text-amber-400'   },
  ARCHIVED: { key: 'archived', bg: 'bg-red-500/10',     text: 'text-red-400'     },
}

// ─── Page ─────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 12

interface PageProps {
  searchParams: Promise<{ page?: string }>
}

export default async function PropertiesPage({ searchParams }: PageProps) {
  const t = await getTranslations('Dashboard.properties')
  const tCommon = await getTranslations('Dashboard.common')
  const locale = resolveLocale(await getLocale())
  const session = await auth()
  if (!session?.user) redirect('/login')

  const isAdmin = session.user.role === 'ADMIN'
  const { page, skip } = parsePagination(
    { page: (await searchParams).page },
    { defaultSize: PAGE_SIZE, maxSize: PAGE_SIZE },
  )

  const where = {
    status: { not: PropertyStatus.ARCHIVED },
    // ADMIN sees all properties; OWNER sees only their own
    ...(isAdmin ? {} : { ownerId: session.user.id }),
  }

  const [properties, total] = await Promise.all([
    db.property.findMany({
      where,
      select: {
        id: true,
        title: true,
        slug: true,
        type: true,
        status: true,
        pricePerNight: true,
        maxGuests: true,
        bedrooms: true,
        bathrooms: true,
        city: true,
        images: {
          where: { isCover: true },
          select: { url: true, alt: true },
          take: 1,
        },
        bookings: {
          where: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] } },
          select: { id: true },
        },
        reviews: {
          where: { isPublished: true },
          select: { rating: true },
        },
      },
      orderBy: { createdAt: 'asc' },
      skip,
      take: PAGE_SIZE,
    }),
    db.property.count({ where }),
  ])
  const totalPages = pageCount(total, PAGE_SIZE)

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-3xl font-extrabold text-text-main tracking-tight break-words">{t('listTitle')}</h2>
          <p className="text-text-muted mt-1">
            {t('listCount', { count: total })}
          </p>
        </div>
        <Link
          href="/dashboard/properties/new"
          className="w-full sm:w-auto justify-center shrink-0 bg-primary text-background px-4 sm:px-6 py-2.5 rounded-2xl font-semibold flex items-center gap-2 shadow-lg shadow-red-900/10 hover:opacity-90 transition-all active:scale-95"
        >
          <span className="material-symbols-outlined text-lg">add</span>
          {t('newProperty')}
        </Link>
      </div>

      {properties.length === 0 ? (
        <div className="bg-surface rounded-xl border border-line p-8 sm:p-16 text-center">
          <span className="material-symbols-outlined text-4xl text-text-muted">home_work</span>
          <p className="text-text-muted mt-2 font-medium">{t('emptyTitle')}</p>
          <p className="text-sm text-text-muted mt-1">{t('emptySubtitle')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {properties.map((property) => {
            const activeBookings = property.bookings.length
            const reviewCount = property.reviews.length
            const avgRating =
              reviewCount > 0
                ? (property.reviews.reduce((sum, r) => sum + r.rating, 0) / reviewCount).toFixed(1)
                : null
            const coverImage = property.images[0]
            const badgeCfg = STATUS_BADGE[property.status] ?? STATUS_BADGE.DRAFT
            const badge = { ...badgeCfg, label: tCommon(`propertyStatus.${badgeCfg.key}`) }

            return (
              <div
                key={property.id}
                className="bg-surface rounded-2xl border border-line shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col min-w-0"
              >
                {/* Cover image */}
                <div className="h-44 bg-wash relative overflow-hidden">
                  {coverImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={coverImage.url}
                      alt={coverImage.alt ?? property.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <span className="material-symbols-outlined text-5xl text-text-muted">home_work</span>
                    </div>
                  )}
                  <span
                    className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[10px] font-bold ${badge.bg} ${badge.text}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Card body */}
                <div className="p-5 flex flex-col gap-4 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold text-text-main text-base truncate">{property.title}</h3>
                      <p className="text-xs text-text-muted mt-0.5 flex items-center gap-1">
                        <span className="material-symbols-outlined text-sm">location_on</span>
                        {property.city}
                      </p>
                    </div>
                    <DeletePropertyButton property={{ id: property.id, title: property.title }} />
                  </div>

                  {/* Stats row */}
                  <div className="grid grid-cols-3 gap-3 text-center [&>*]:min-w-0">
                    <div className="bg-wash rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider break-words">{t('statBookings')}</p>
                      <p className="text-sm font-bold text-text-main mt-0.5 break-words">{activeBookings}</p>
                    </div>
                    <div className="bg-wash rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider break-words">{t('statRating')}</p>
                      <p className="text-sm font-bold text-text-main mt-0.5 break-words">
                        {avgRating ? (
                          <span className="flex items-center justify-center gap-0.5">
                            <span className="material-symbols-outlined text-amber-400 text-sm" style={{ fontVariationSettings: "'FILL' 1" }}>star</span>
                            {avgRating}
                          </span>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </p>
                    </div>
                    <div className="bg-wash rounded-xl p-2.5">
                      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider break-words">{t('statNight')}</p>
                      <p className="text-sm font-bold text-text-main mt-0.5 break-words">{fmtCurrency(property.pricePerNight, locale)}</p>
                    </div>
                  </div>

                  {/* Amenities row */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-sm">bed</span>
                      {t('bedrooms', { count: property.bedrooms })}
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-sm">bathtub</span>
                      {t('bathrooms', { count: property.bathrooms })}
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-sm">group</span>
                      {t('upToGuests', { count: property.maxGuests })}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-line mt-auto">
                    <PropertyManageButton
                      property={{ id: property.id, title: property.title, slug: property.slug }}
                    />
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <PaginationLinks page={page} totalPages={totalPages} total={total} />
    </div>
  )
}
