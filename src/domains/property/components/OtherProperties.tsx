import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, BedDouble, MapPin, Users } from 'lucide-react'
import { getTranslations } from 'next-intl/server'
import { listProperties } from '@/domains/property/services/propertyService'
import { resolveImageUrl } from '@/shared/lib/cloudinary'

/** The same owner's other ACTIVE properties; renders nothing when there are none. */
export default async function OtherProperties({ ownerId, excludeId }: { ownerId: string; excludeId: string }) {
  const { data } = await listProperties(1, 100, ownerId)
  const others = data?.properties.filter((property) => property.id !== excludeId) ?? []
  if (others.length === 0) return null

  const t = await getTranslations('Rooms')

  return (
    <section aria-labelledby="otras-propiedades-title" className="bg-background pb-24 lg:pb-32">
      <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
        <h2
          id="otras-propiedades-title"
          className="max-w-2xl text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl"
        >
          {t('othersTitle')}
        </h2>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {others.map((property) => {
            const cover = property.images[0]
            return (
              <li
                key={property.id}
                className="flex flex-col overflow-hidden rounded-3xl bg-surface ring-1 ring-line shadow-soft"
              >
                <div className="relative aspect-[4/3] w-full bg-wash">
                  {cover ? (
                    <Image
                      src={resolveImageUrl(cover, { width: 800 })}
                      alt={cover.alt ?? property.title}
                      fill
                      sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                      className="object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-text-muted">
                      <BedDouble size={32} aria-hidden />
                      <span className="font-body text-sm">{t('placeholder')}</span>
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-3 p-6">
                  <h3 className="font-display text-xl leading-snug text-text-main">{property.title}</h3>
                  <p className="flex items-center gap-2 font-body text-sm text-text-muted">
                    <MapPin size={16} className="shrink-0 text-primary" aria-hidden />
                    <span>{property.city}</span>
                  </p>
                  <p className="flex items-center gap-2 font-body text-sm text-text-muted">
                    <Users size={16} className="shrink-0 text-primary" aria-hidden />
                    <span>{t('guests', { count: property.maxGuests })}</span>
                  </p>
                  <Link
                    href={`/property/${property.slug}`}
                    className="mt-auto inline-flex w-fit items-center gap-2 pt-1 font-body text-sm font-medium text-primary transition-opacity hover:opacity-80"
                  >
                    {t('viewDetails')}
                    <ArrowRight size={16} aria-hidden />
                  </Link>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
