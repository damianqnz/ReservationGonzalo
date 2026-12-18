import Image from 'next/image'
import { BedDouble, Bath, Users } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { RoomType } from '@/generated/prisma/client'
import { getActivePropertyWithRoomsBySlug } from '@/domains/property/services/propertyService'

const PROPERTY_SLUG = 'casa-mo'

/** Home section with one card per active room of the house; renders nothing if the property is missing. */
export default async function RoomsSection() {
  const property = await getActivePropertyWithRoomsBySlug(PROPERTY_SLUG)
  if (!property || property.rooms.length === 0) return null

  const t = await getTranslations('Rooms')

  return (
    <section
      id="habitaciones"
      data-spy="#habitaciones"
      aria-labelledby="habitaciones-title"
      className="bg-background py-20 lg:py-28 scroll-mt-24"
    >
      <div className="mx-auto max-w-6xl px-4 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-sm font-medium uppercase tracking-widest text-primary">{t('eyebrow')}</p>
          <h2
            id="habitaciones-title"
            className="mt-2 font-display text-[clamp(1.75rem,4vw,2.75rem)] font-extrabold leading-[1.1] tracking-tight text-text-main"
          >
            {t('title')}
          </h2>
          <p className="mt-4 font-body text-base leading-relaxed text-text-muted">{t('lede')}</p>
        </div>

        <ul className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {property.rooms.map((room) => {
            const isWhole = room.type === RoomType.ENTIRE_PLACE
            const image = room.images[0]
            return (
              <li
                key={room.id}
                data-room-card={isWhole ? 'whole' : 'room'}
                className={`flex flex-col overflow-hidden rounded-3xl shadow-soft ${
                  isWhole
                    ? 'bg-primary/5 ring-2 ring-primary sm:col-span-2 lg:col-span-3'
                    : 'bg-surface ring-1 ring-black/5'
                }`}
              >
                {!isWhole && (
                  <div className="relative aspect-[4/3] w-full bg-surface">
                    {image ? (
                      <Image
                        src={image.url}
                        alt={image.alt ?? room.name}
                        fill
                        sizes="(min-width: 1024px) 384px, (min-width: 640px) 50vw, 100vw"
                        className="object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-black/[0.04] text-text-muted">
                        <BedDouble size={36} aria-hidden="true" />
                        <span className="font-body text-sm">{t('placeholder')}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className={`flex flex-1 flex-col gap-3 p-6 ${isWhole ? 'lg:p-10' : ''}`}>
                  <h3 className="font-display text-xl font-bold text-text-main">{room.name}</h3>
                  {room.bedsList && (
                    <p className="flex items-start gap-2 font-body text-sm text-text-muted">
                      <BedDouble size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                      {room.bedsList}
                    </p>
                  )}
                  <p className="flex items-center gap-2 font-body text-sm text-text-muted">
                    <Users size={16} className="shrink-0" aria-hidden="true" />
                    {t('guests', { count: room.maxGuests })}
                  </p>
                  {room.bathrooms > 0 && (
                    <p className="flex items-center gap-2 font-body text-sm text-text-muted">
                      <Bath size={16} className="shrink-0" aria-hidden="true" />
                      {t('bathrooms', { count: room.bathrooms })}
                    </p>
                  )}
                  <a
                    href="#reservar"
                    className="mt-auto inline-flex h-11 w-fit items-center rounded-full bg-primary px-6 font-body text-sm font-medium text-background transition-opacity hover:opacity-90"
                  >
                    {t('book')}
                  </a>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
