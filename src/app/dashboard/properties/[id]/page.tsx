import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import {
  ArrowLeft,
  BedDouble,
  CalendarCheck,
  ChevronRight,
  Coins,
  Eye,
  Image as ImageIcon,
  KeyRound,
  MapPin,
  Pencil,
  RefreshCw,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { BookingStatus } from '@/generated/prisma/client'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import { resolveLocale, type Locale } from '@/i18n/config'
import { resolvePropertyAccess } from '@/domains/property/lib/propertyAccess'
import { buildPropertyReadiness, type ReadinessItemId } from '@/domains/property/lib/propertyReadiness'
import PropertyStatusButton from '@/domains/property/components/PropertyStatusButton'
import PropertyReadinessChecklist from '@/domains/property/components/PropertyReadinessChecklist'

interface PageProps {
  params: Promise<{ id: string }>
}

const STATUS_BADGE: Record<string, { key: 'active' | 'draft' | 'inactive' | 'archived'; bg: string; text: string }> = {
  ACTIVE: { key: 'active', bg: 'bg-emerald-500/10', text: 'text-emerald-400' },
  DRAFT: { key: 'draft', bg: 'bg-wash', text: 'text-text-main' },
  INACTIVE: { key: 'inactive', bg: 'bg-amber-500/10', text: 'text-amber-400' },
  ARCHIVED: { key: 'archived', bg: 'bg-red-500/10', text: 'text-red-400' },
}

const TYPE_KEYS: Record<string, 'typeApartment' | 'typeHouse' | 'typeVilla' | 'typeStudio' | 'typeRoom'> = {
  APARTMENT: 'typeApartment',
  HOUSE: 'typeHouse',
  VILLA: 'typeVilla',
  STUDIO: 'typeStudio',
  ROOM: 'typeRoom',
}

function fmtCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(amount)
}

function hasText(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

interface HubSection {
  key: string
  href: string
  icon: LucideIcon
  title: string
  summary: string
}

export default async function PropertyHubPage({ params }: PageProps) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const { id } = await params

  const property = await db.property.findUnique({
    where: { id },
    select: {
      id: true,
      ownerId: true,
      title: true,
      slug: true,
      status: true,
      type: true,
      description: true,
      address: true,
      city: true,
      pricePerNight: true,
      maxGuests: true,
      bedrooms: true,
      bathrooms: true,
      hasRooms: true,
      accessCode: true,
      wifiName: true,
      wifiPassword: true,
      floor: true,
      accessInstructions: true,
      contactPhone: true,
      images: {
        where: { isCover: true },
        orderBy: { order: 'asc' },
        select: { id: true, url: true, publicId: true, alt: true },
        take: 1,
      },
      _count: {
        select: {
          images: true,
          rooms: true,
          seasonalPrices: true,
          pricingRules: true,
          icalSyncs: true,
          bookings: {
            where: { status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] } },
          },
        },
      },
    },
  })

  const access = resolvePropertyAccess(session.user, property)
  if (access === 'login') redirect('/login')
  if (access !== 'ok' || !property) notFound()

  const tHub = await getTranslations('Dashboard.property.hub')
  const tCommon = await getTranslations('Dashboard.common')
  const tNew = await getTranslations('Dashboard.newProperty')
  const tProps = await getTranslations('Dashboard.properties')
  const locale = resolveLocale(await getLocale())

  const cover = property.images[0]
  const coverUrl = cover ? resolveImageUrl(cover) : null
  const badgeCfg = STATUS_BADGE[property.status] ?? STATUS_BADGE.DRAFT
  const statusLabel = tCommon(`propertyStatus.${badgeCfg.key}`)

  // Only a boolean leaves this server component — access codes and WiFi passwords are never rendered here.
  const hasAccessDetails =
    hasText(property.accessCode) ||
    hasText(property.wifiName) ||
    hasText(property.wifiPassword) ||
    hasText(property.floor) ||
    hasText(property.accessInstructions) ||
    hasText(property.contactPhone)

  const readiness = buildPropertyReadiness({
    title: property.title,
    description: property.description,
    address: property.address,
    city: property.city,
    pricePerNight: property.pricePerNight,
    hasRooms: property.hasRooms,
    roomsCount: property._count.rooms,
    imagesCount: property._count.images,
    hasAccessDetails,
  })

  const readinessLabels: Record<ReadinessItemId, string> = {
    details: tHub('readiness.items.details'),
    location: tHub('readiness.items.location'),
    pricing: tHub('readiness.items.pricing'),
    photos: tHub('readiness.items.photos'),
    rooms: tHub('readiness.items.rooms'),
    access: tHub('readiness.items.access'),
  }

  const readinessHrefs: Record<ReadinessItemId, string> = {
    details: `/dashboard/properties/${property.id}/edit`,
    location: `/dashboard/properties/${property.id}/edit`,
    pricing: `/dashboard/properties/${property.id}/pricing`,
    photos: `/dashboard/properties/${property.id}/images`,
    rooms: `/dashboard/properties/${property.id}/rooms`,
    access: `/dashboard/properties/${property.id}/access`,
  }

  const typeKey = TYPE_KEYS[property.type]
  const roomsSummary = !property.hasRooms
    ? tHub('summaries.singleUnit')
    : property._count.rooms === 0
      ? tHub('summaries.roomsNone')
      : tHub('summaries.roomsValue', { count: property._count.rooms })

  const sections: HubSection[] = [
    {
      key: 'details',
      href: `/dashboard/properties/${property.id}/edit`,
      icon: Pencil,
      title: tHub('sections.details'),
      summary: tHub('summaries.detailsValue', {
        type: typeKey ? tNew(typeKey) : property.type,
        guests: property.maxGuests,
        bedrooms: property.bedrooms,
        bathrooms: property.bathrooms,
      }),
    },
    {
      key: 'rooms',
      href: `/dashboard/properties/${property.id}/rooms`,
      icon: BedDouble,
      title: tHub('sections.rooms'),
      summary: roomsSummary,
    },
    {
      key: 'photos',
      href: `/dashboard/properties/${property.id}/images`,
      icon: ImageIcon,
      title: tHub('sections.photos'),
      summary: tHub('summaries.photosValue', { count: property._count.images }),
    },
    {
      key: 'pricing',
      href: `/dashboard/properties/${property.id}/pricing`,
      icon: Coins,
      title: tHub('sections.pricing'),
      summary: tHub('summaries.pricingValue', {
        price: fmtCurrency(property.pricePerNight, locale),
        seasons: property._count.seasonalPrices,
        rules: property._count.pricingRules,
      }),
    },
    {
      key: 'access',
      href: `/dashboard/properties/${property.id}/access`,
      icon: KeyRound,
      title: tHub('sections.access'),
      summary: hasAccessDetails ? tHub('summaries.accessReady') : tHub('summaries.accessMissing'),
    },
    {
      key: 'calendars',
      href: `/dashboard/properties/${property.id}/ical`,
      icon: RefreshCw,
      title: tHub('sections.calendars'),
      summary: tHub('summaries.calendarsValue', { count: property._count.icalSyncs }),
    },
    {
      key: 'reservations',
      href: `/dashboard/reservations?propertyId=${property.id}`,
      icon: CalendarCheck,
      title: tHub('sections.reservations'),
      summary: tHub('summaries.reservationsValue', { count: property._count.bookings }),
    },
  ]

  return (
    <div className="mx-auto max-w-4xl space-y-6 min-w-0">
      <Link
        href="/dashboard/properties"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-text-muted transition-colors hover:text-text-main"
      >
        <ArrowLeft aria-hidden="true" size={16} />
        {tProps('listTitle')}
      </Link>

      <section className="overflow-hidden rounded-2xl border border-line bg-surface min-w-0">
        <div className="relative aspect-[16/9] w-full bg-wash sm:aspect-[21/9]">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverUrl}
              alt={cover?.alt ?? property.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-text-muted">
              <ImageIcon aria-hidden="true" size={32} />
              <p className="text-sm break-words">{tHub('noCover')}</p>
              <Link
                href={`/dashboard/properties/${property.id}/images`}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 py-2 text-sm font-medium text-text-main transition-colors hover:bg-surface"
              >
                {tHub('addPhotos')}
              </Link>
            </div>
          )}
          <span
            className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-[11px] font-medium ${badgeCfg.bg} ${badgeCfg.text}`}
          >
            {statusLabel}
          </span>
        </div>

        <div className="space-y-4 p-4 sm:p-6 min-w-0">
          <div className="min-w-0">
            <h1 className="font-display text-2xl text-text-main break-words sm:text-3xl">
              {property.title}
            </h1>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-text-muted">
              <MapPin aria-hidden="true" size={15} className="shrink-0" />
              <span className="min-w-0 break-words">{property.city}</span>
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <PropertyStatusButton propertyId={property.id} status={property.status} />

            <Link
              href={`/dashboard/properties/${property.id}/edit`}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-text-main transition-colors hover:bg-wash"
            >
              <Pencil aria-hidden="true" size={16} />
              {tHub('edit')}
            </Link>

            {property.status === 'ACTIVE' ? (
              <Link
                href={`/property/${property.slug}`}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-text-main transition-colors hover:bg-wash"
              >
                <Eye aria-hidden="true" size={16} />
                {tHub('preview')}
              </Link>
            ) : (
              <span
                aria-disabled="true"
                className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-text-muted opacity-60"
              >
                <Eye aria-hidden="true" size={16} />
                {tHub('preview')}
              </span>
            )}
          </div>

          {property.status !== 'ACTIVE' && (
            <p className="text-xs text-text-muted break-words">{tHub('previewUnavailable')}</p>
          )}
        </div>
      </section>

      <PropertyReadinessChecklist
        readiness={readiness}
        title={tHub('readiness.title')}
        progressLabel={tHub('readiness.progress', {
          done: readiness.completed,
          total: readiness.total,
        })}
        doneLabel={tHub('readiness.done')}
        pendingLabel={tHub('readiness.pending')}
        labels={readinessLabels}
        hrefs={readinessHrefs}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
        {sections.map((section) => {
          const Icon = section.icon
          return (
            <Link
              key={section.key}
              href={section.href}
              className="flex min-h-11 items-start gap-3 rounded-2xl border border-line bg-surface p-4 transition-[background-color,transform] hover:bg-wash active:scale-[0.99] min-w-0"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-wash text-primary">
                <Icon aria-hidden="true" size={18} />
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display text-lg text-text-main break-words">
                    {section.title}
                  </span>
                  <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-text-muted" />
                </span>
                <span className="block text-sm text-text-muted break-words">
                  {section.summary}
                </span>
              </span>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
