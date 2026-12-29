import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Bath, BedDouble, Images as ImagesIcon, Pencil, Plus } from 'lucide-react'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import DeleteRoomButton from '@/domains/room/components/DeleteRoomButton'
import { getLocale, getTranslations } from 'next-intl/server'
import { resolveLocale, type Locale } from '@/i18n/config'

interface Props {
  params: Promise<{ id: string }>
}

const ROOM_TYPE_KEY: Record<string, 'single' | 'double' | 'twin' | 'suite' | 'juniorSuite' | 'family' | 'studio' | 'entirePlace'> = {
  SINGLE: 'single',
  DOUBLE: 'double',
  TWIN: 'twin',
  SUITE: 'suite',
  JUNIOR_SUITE: 'juniorSuite',
  FAMILY: 'family',
  STUDIO: 'studio',
  ENTIRE_PLACE: 'entirePlace',
}

const STATUS_BADGE: Record<string, { key: 'active' | 'inactive' | 'maintenance'; bg: string; text: string }> = {
  ACTIVE:      { key: 'active',      bg: 'bg-emerald-500/10', text: 'text-emerald-400' },
  INACTIVE:    { key: 'inactive',    bg: 'bg-amber-500/10',   text: 'text-amber-400'   },
  MAINTENANCE: { key: 'maintenance', bg: 'bg-red-500/10',     text: 'text-red-400'     },
}

function fmtCurrency(amount: number, locale: Locale) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(amount)
}

export default async function PropertyRoomsPage({ params }: Props) {
  const t = await getTranslations('Dashboard.rooms')
  const tCommon = await getTranslations('Dashboard.common')
  const locale = resolveLocale(await getLocale())
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') redirect('/dashboard')

  const { id } = await params

  const property = await db.property.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      ownerId: true,
      rooms: {
        orderBy: { order: 'asc' },
        select: {
          id: true,
          name: true,
          description: true,
          type: true,
          status: true,
          maxGuests: true,
          bedrooms: true,
          bathrooms: true,
          beds: true,
          pricePerNight: true,
          order: true,
          images: {
            where: { isCover: true },
            select: { url: true, publicId: true, alt: true },
            take: 1,
          },
          bookings: {
            where: {
              status: { in: ['PENDING', 'CONFIRMED'] },
            },
            select: { id: true },
          },
        },
      },
    },
  })

  if (!property) notFound()
  if (property.ownerId !== session.user.id && session.user.role !== 'ADMIN') redirect('/dashboard')

  return (
    <div className="space-y-8 min-w-0">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4 min-w-0">
          <Link
            href={`/dashboard/properties/${id}`}
            className="p-2 shrink-0 rounded-lg hover:bg-wash transition-colors text-text-muted hover:text-text-main"
            title={tCommon('back')}
            aria-label={tCommon('back')}
          >
            <ArrowLeft aria-hidden="true" size={18} />
          </Link>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-0.5 break-words">
              {property.title}
            </p>
            <h2 className="font-display text-2xl text-text-main tracking-tight break-words">
              {t('title')}
            </h2>
            <p className="text-text-muted text-sm mt-0.5">
              {t('listCount', { count: property.rooms.length })}
            </p>
          </div>
        </div>
        <Link
          href={`/dashboard/properties/${id}/rooms/new`}
          className="w-full sm:w-auto justify-center shrink-0 bg-primary text-background px-4 sm:px-5 py-2.5 rounded-2xl font-semibold flex items-center gap-2 shadow-lg shadow-red-900/10 hover:opacity-90 transition-all active:scale-95 text-sm"
        >
          <Plus aria-hidden="true" size={18} />
          {t('newButton')}
        </Link>
      </div>

      {/* Empty state */}
      {property.rooms.length === 0 ? (
        <div className="bg-surface rounded-xl border border-line p-8 sm:p-16 text-center">
          <BedDouble aria-hidden="true" size={32} className="text-text-muted" />
          <p className="text-text-muted mt-2 font-medium">{t('emptyTitle')}</p>
          <p className="text-sm text-text-muted mt-1">
            {t('emptySubtitle')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {property.rooms.map((room) => {
            const coverImage = room.images[0]
            const badgeCfg = STATUS_BADGE[room.status] ?? STATUS_BADGE.ACTIVE
            const badge = { ...badgeCfg, label: tCommon(`roomStatus.${badgeCfg.key}`) }
            const roomTypeKey = ROOM_TYPE_KEY[room.type]
            const activeBookings = room.bookings.length
            const resolvedUrl = coverImage ? resolveImageUrl(coverImage) : null

            return (
              <div
                key={room.id}
                className="bg-surface rounded-2xl border border-line shadow-sm hover:shadow-md transition-shadow overflow-hidden flex flex-col min-w-0"
              >
                {/* Cover image */}
                <div className="h-40 bg-wash relative overflow-hidden">
                  {resolvedUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={resolvedUrl}
                      alt={coverImage?.alt ?? room.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <BedDouble aria-hidden="true" size={40} className="text-text-muted" />
                    </div>
                  )}
                  <span
                    className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-[10px] font-bold ${badge.bg} ${badge.text}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Card body */}
                <div className="p-5 flex flex-col gap-3 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold text-text-main text-base truncate">{room.name}</h3>
                      <p className="text-xs text-text-muted mt-0.5">
                        {roomTypeKey ? tCommon(`roomType.${roomTypeKey}`) : room.type}
                      </p>
                    </div>
                    <DeleteRoomButton room={{ id: room.id, name: room.name }} />
                  </div>

                  {/* Stats */}
                  <div className="grid grid-cols-3 gap-2 text-center [&>*]:min-w-0">
                    <div className="bg-wash rounded-xl p-2">
                      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider break-words">{t('statBookings')}</p>
                      <p className="text-sm font-bold text-text-main mt-0.5 break-words">{activeBookings}</p>
                    </div>
                    <div className="bg-wash rounded-xl p-2">
                      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider break-words">{t('statNight')}</p>
                      <p className="text-sm font-bold text-text-main mt-0.5 break-words">{fmtCurrency(room.pricePerNight, locale)}</p>
                    </div>
                    <div className="bg-wash rounded-xl p-2">
                      <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider break-words">{t('statGuests')}</p>
                      <p className="text-sm font-bold text-text-main mt-0.5 break-words">{t('upToGuests', { count: room.maxGuests })}</p>
                    </div>
                  </div>

                  {/* Amenities */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
                    <span className="flex items-center gap-1">
                      <BedDouble aria-hidden="true" size={14} className="shrink-0" />
                      {t('bedroomsShort', { count: room.bedrooms })}
                    </span>
                    <span className="flex items-center gap-1">
                      <Bath aria-hidden="true" size={14} className="shrink-0" />
                      {t('bathroomsShort', { count: room.bathrooms })}
                    </span>
                    <span className="flex items-center gap-1">
                      <BedDouble aria-hidden="true" size={14} className="shrink-0" />
                      {t('beds', { count: room.beds })}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-line flex items-center gap-2 mt-auto">
                    <Link
                      href={`/dashboard/properties/${id}/rooms/${room.id}/images`}
                      className="flex-1 min-w-0 text-center text-xs font-bold text-text-main border border-line rounded-lg py-2 hover:bg-wash transition-colors flex items-center justify-center gap-1"
                    >
                      <ImagesIcon aria-hidden="true" size={14} className="shrink-0" />
                      {t('imagesButton')}
                    </Link>
                    <Link
                      href={`/dashboard/properties/${id}/rooms/${room.id}/edit`}
                      className="flex-1 min-w-0 text-center text-xs font-bold text-primary border border-primary/30 rounded-lg py-2 hover:bg-primary/5 transition-colors flex items-center justify-center gap-1"
                    >
                      <Pencil aria-hidden="true" size={14} className="shrink-0" />
                      {t('editButton')}
                    </Link>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
