import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import ImageUploader, { type UploadedImage } from '@/domains/property/components/ImageUploader'
import { getTranslations } from 'next-intl/server'

interface Props {
  params: Promise<{ id: string; roomId: string }>
}

export default async function RoomImagesPage({ params }: Props) {
  const t = await getTranslations('Dashboard.rooms')
  const tCommon = await getTranslations('Dashboard.common')
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') redirect('/dashboard')

  const { id: propertyId, roomId } = await params

  const room = await db.room.findUnique({
    where: { id: roomId },
    select: {
      id: true,
      name: true,
      propertyId: true,
      images: {
        orderBy: { order: 'asc' },
        select: {
          id: true,
          publicId: true,
          url: true,
          isCover: true,
          alt: true,
          order: true,
        },
      },
      property: {
        select: {
          id: true,
          title: true,
          slug: true,
          ownerId: true,
        },
      },
    },
  })

  if (!room || room.propertyId !== propertyId) notFound()
  if (room.property.ownerId !== session.user.id && session.user.role !== 'ADMIN') {
    redirect('/dashboard')
  }

  const images: UploadedImage[] = room.images.map((img) => ({
    ...img,
    url: resolveImageUrl(img),
    alt: img.alt,
  }))

  const folder = `properties/${room.property.slug}/rooms/${room.id}`

  return (
    <div className="space-y-8 min-w-0">
      {/* Header */}
      <div className="flex items-center gap-4 min-w-0">
        <Link
          href={`/dashboard/properties/${propertyId}/images`}
          className="p-2 shrink-0 rounded-lg hover:bg-wash transition-colors text-text-muted hover:text-text-main"
          title={tCommon('back')}
          aria-label={tCommon('back')}
        >
          <span className="material-symbols-outlined text-lg">arrow_back</span>
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-0.5 break-words">
            {room.property.title}
          </p>
          <h2 className="text-2xl font-extrabold text-text-main tracking-tight break-words">
            {t('imagesTitle', { name: room.name })}
          </h2>
          <p className="text-text-muted text-sm mt-0.5 break-words">
            {t('imagesSubtitle')}
          </p>
        </div>
      </div>

      {/* Uploader */}
      <div className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6">
        <ImageUploader
          folder={folder}
          initialImages={images}
          saveImageUrl={`/api/rooms/${room.id}/images`}
          imageBaseUrl={`/api/rooms/${room.id}/images`}
          maxImages={10}
        />
      </div>
    </div>
  )
}
