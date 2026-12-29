import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, BedDouble } from 'lucide-react'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import { type UploadedImage } from '@/domains/property/components/ImageUploader'
import ImagesClient from '@/domains/property/components/ImagesClient'
import { getTranslations } from 'next-intl/server'

interface Props {
  params: Promise<{ id: string }>
}

export default async function PropertyImagesPage({ params }: Props) {
  const t = await getTranslations('Dashboard.properties')
  const tCommon = await getTranslations('Dashboard.common')
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') redirect('/dashboard')

  const { id } = await params

  const property = await db.property.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      slug: true,
      ownerId: true,
      hasRooms: true,
      images: {
        orderBy: { order: 'asc' },
        select: {
          id: true,
          publicId: true,
          url: true,
          isCover: true,
          alt: true,
          order: true,
          category: true,
        },
      },
      rooms: {
        where: { status: 'ACTIVE' },
        orderBy: { order: 'asc' },
        select: { id: true, name: true },
      },
    },
  })

  if (!property) notFound()
  if (property.ownerId !== session.user.id && session.user.role !== 'ADMIN') redirect('/dashboard')

  // Resolve display URLs server-side
  const images: UploadedImage[] = property.images.map((img) => ({
    ...img,
    url: resolveImageUrl(img),
    alt: img.alt,
    category: img.category ?? undefined,
  }))

  return (
    <div className="space-y-8 min-w-0">
      {/* Header */}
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
          <h2 className="font-display text-2xl text-text-main tracking-tight break-words">
            {t('imagesTitle', { title: property.title })}
          </h2>
          <p className="text-text-muted text-sm mt-0.5 break-words">
            {t('imagesSubtitle')}
          </p>
        </div>
      </div>

      {/* Summary + tip + uploader (client) */}
      <ImagesClient
        propertyId={property.id}
        propertySlug={property.slug}
        initialImages={images}
      />

      {/* Rooms section (if property has rooms) */}
      {property.hasRooms && property.rooms.length > 0 && (
        <div className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 min-w-0">
          <h3 className="text-base font-bold text-text-main mb-4">{t('imagesRoomsTitle')}</h3>
          <div className="space-y-2">
            {property.rooms.map((room) => (
              <Link
                key={room.id}
                href={`/dashboard/properties/${property.id}/rooms/${room.id}/images`}
                className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-line hover:border-primary/30 hover:bg-wash transition-all group min-w-0"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BedDouble aria-hidden="true" size={18} className="shrink-0 text-text-muted" />
                  <span className="text-sm font-medium text-text-main truncate">{room.name}</span>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="shrink-0 text-text-muted transition-colors group-hover:text-primary"
                />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
