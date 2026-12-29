import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import RoomEditForm from '@/domains/room/components/RoomEditForm'
import { getTranslations } from 'next-intl/server'

interface Props {
  params: Promise<{ id: string; roomId: string }>
}

export default async function EditRoomPage({ params }: Props) {
  const t = await getTranslations('Dashboard.rooms')
  const tCommon = await getTranslations('Dashboard.common')
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') redirect('/dashboard')

  const { id, roomId } = await params

  const room = await db.room.findUnique({
    where: { id: roomId, propertyId: id },
    select: {
      id: true,
      name: true,
      description: true,
      type: true,
      status: true,
      maxGuests: true,
      bedrooms: true,
      bathrooms: true,
      bathroomType: true,
      beds: true,
      bedsList: true,
      services: true,
      pricePerNight: true,
      order: true,
      property: { select: { ownerId: true, title: true } },
    },
  })

  if (!room) notFound()
  if (room.property.ownerId !== session.user.id && session.user.role !== 'ADMIN') redirect('/dashboard')

  return (
    <div className="space-y-8 max-w-2xl min-w-0">
      {/* Header */}
      <div className="flex items-center gap-4 min-w-0">
        <Link
          href={`/dashboard/properties/${id}/rooms`}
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
          <h2 className="text-2xl font-extrabold text-text-main tracking-tight break-words">{t('editTitle')}</h2>
          <p className="text-text-muted text-sm mt-0.5 break-words">{room.name}</p>
        </div>
      </div>

      <RoomEditForm propertyId={id} room={room} />
    </div>
  )
}
