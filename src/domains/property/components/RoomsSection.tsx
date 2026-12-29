import Image from 'next/image'
import Link from 'next/link'
import type { ComponentType, ReactNode } from 'react'
import { ArrowRight, Baby, Bath, BedDouble, Check, CigaretteOff, PawPrint, Users } from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import { RoomType } from '@/generated/prisma/client'
import { getActivePropertyWithRoomsBySlug } from '@/domains/property/services/propertyService'
import { resolveLocale } from '@/i18n/config'
import { FEATURED_PROPERTY_SLUG } from '@/domains/property/lib/featuredProperty'
import { amenityLabel } from '../lib/amenities'
import { bedsKey, roomNameKey } from './roomLabels'

const WHOLE_HOUSE_POSTER = '/world/stop-0-exterior.webp'

/** Stored JSON string arrays (services checklist values); non-JSON or non-array input yields []. */
function parseStringList(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : []
  } catch {
    return []
  }
}

function DetailGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <h3 className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">{title}</h3>
      {children}
    </div>
  )
}

/** A single configured house-rule fact (pets / children / smoking). */
function RuleRow({
  Icon,
  label,
  value,
}: {
  Icon: ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>
  label: string
  value: string
}) {
  return (
    <li className="flex items-baseline gap-3 font-body text-base">
      <Icon size={16} className="shrink-0 self-center text-primary" aria-hidden />
      <span className="text-text-muted">{label}</span>
      <span className="ml-auto text-right text-text-main">{value}</span>
    </li>
  )
}

function RoomPlaceholder({ label }: { label: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-wash text-text-muted">
      <BedDouble size={32} aria-hidden />
      <span className="font-body text-sm">{label}</span>
    </div>
  )
}

/**
 * Public offer section (#habitaciones): rooms, property amenities, services,
 * check-in/out, cancellation policy and house rules — everything the owner
 * configured for the ACTIVE property. Empty fields are omitted, nothing is
 * invented. The anchor renders even when the property is missing so the navbar
 * link never dead-ends.
 */
export default async function RoomsSection() {
  const property = await getActivePropertyWithRoomsBySlug(FEATURED_PROPERTY_SLUG)
  const t = await getTranslations('Rooms')
  const tProperty = await getTranslations('Property')
  const locale = resolveLocale(await getLocale())

  if (!property) {
    return (
      <section
        id="habitaciones"
        data-spy="#habitaciones"
        aria-hidden="true"
        className="scroll-mt-28 bg-background"
      />
    )
  }

  const servicesCatalog = await getTranslations('Dashboard.room.services')
  const serviceLabels = (servicesCatalog.raw('serviceLabels') ?? {}) as Record<string, string>
  const translateService = (value: string) => serviceLabels[value] ?? value

  type Room = (typeof property.rooms)[number]

  const wholeRoom = property.rooms.find((room) => room.type === RoomType.ENTIRE_PLACE)
  const otherRooms = property.rooms.filter((room) => room.id !== wholeRoom?.id)

  const amenities = property.amenities.map((a) => amenityLabel(a.amenity.name, locale))
  const services = parseStringList(property.services).map(translateService)
  const hasOfferLists = amenities.length > 0 || services.length > 0

  const houseRules = property.houseRules?.trim()
  const policy = property.cancellationPolicy
  const hasArrival = Boolean(property.checkInTime || property.checkOutTime || policy)

  const detailsHref = (room: Room) => `/property/${property.slug}?roomId=${room.id}`

  const roomServices = (room: Room) => parseStringList(room.services).map(translateService)

  const roomName = (room: Room) => {
    const key = roomNameKey(room.name)
    return key ? t(`names.${key}`) : room.name
  }

  /** Room title, description and configured specs (beds, guests, baths). */
  const roomSummary = (room: Room) => {
    const bedsI18nKey = bedsKey(room.bedsList)
    const bedsLabel = bedsI18nKey ? t(`beds.${bedsI18nKey}`) : room.bedsList
    return (
      <>
        <h3 className="font-display text-xl leading-snug text-text-main">{roomName(room)}</h3>
        {room.description?.trim() && (
          <p className="text-pretty font-body text-sm leading-relaxed text-text-muted">{room.description}</p>
        )}
        <div className="flex flex-col gap-2 pt-1 font-body text-sm text-text-muted">
          {bedsLabel && (
            <p className="flex items-start gap-2">
              <BedDouble size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
              <span>{bedsLabel}</span>
            </p>
          )}
          <p className="flex items-center gap-2">
            <Users size={16} className="shrink-0 text-primary" aria-hidden />
            <span>{t('guests', { count: room.maxGuests })}</span>
          </p>
          {room.bathrooms > 0 && (
            <p className="flex items-center gap-2">
              <Bath size={16} className="shrink-0 text-primary" aria-hidden />
              <span>{t('bathrooms', { count: room.bathrooms })}</span>
            </p>
          )}
        </div>
      </>
    )
  }

  const wholeImage = wholeRoom
    ? (wholeRoom.images[0] ?? { url: WHOLE_HOUSE_POSTER, alt: undefined })
    : undefined

  return (
    <section
      id="habitaciones"
      data-spy="#habitaciones"
      aria-labelledby="habitaciones-title"
      className="scroll-mt-28 bg-background py-24 lg:py-32"
    >
      <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
        <header className="max-w-2xl">
          <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">{t('eyebrow')}</p>
          <h2
            id="habitaciones-title"
            className="mt-4 text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl lg:text-5xl"
          >
            {t('title')}
          </h2>
          <p className="mt-5 text-pretty font-body text-base leading-relaxed text-text-muted">{t('lede')}</p>
        </header>

        {property.rooms.length > 0 && (
          <div className="mt-14 space-y-6 lg:mt-16">
            {wholeRoom && (
              <article
                data-room-card="whole"
                className="grid overflow-hidden rounded-3xl bg-surface ring-1 ring-line shadow-soft lg:grid-cols-2"
              >
                <div className="relative min-h-64 w-full bg-wash lg:min-h-96">
                  {wholeImage ? (
                    <Image
                      src={wholeImage.url}
                      alt={wholeImage.alt ?? t('names.whole')}
                      fill
                      sizes="(min-width: 1024px) 50vw, 100vw"
                      className="object-cover"
                    />
                  ) : (
                    <RoomPlaceholder label={t('placeholder')} />
                  )}
                </div>
                <div className="flex flex-col gap-5 p-8 lg:p-12">
                  {roomSummary(wholeRoom)}
                  <Link
                    href={detailsHref(wholeRoom)}
                    className="mt-auto inline-flex h-12 w-fit items-center rounded-full bg-primary px-7 font-body text-sm font-medium text-background transition-opacity hover:opacity-90"
                  >
                    {t('viewDetails')}
                  </Link>
                </div>
              </article>
            )}

            {otherRooms.length > 0 && (
              <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {otherRooms.map((room) => {
                  const image = room.images[0]
                  const perRoomServices = roomServices(room)
                  return (
                    <li
                      key={room.id}
                      data-room-card="room"
                      className="flex flex-col overflow-hidden rounded-3xl bg-surface ring-1 ring-line shadow-soft"
                    >
                      <div className="relative aspect-[4/3] w-full bg-wash">
                        {image ? (
                          <Image
                            src={image.url}
                            alt={image.alt ?? roomName(room)}
                            fill
                            sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                            className="object-cover"
                          />
                        ) : (
                          <RoomPlaceholder label={t('placeholder')} />
                        )}
                      </div>
                      <div className="flex flex-1 flex-col gap-4 p-6">
                        {roomSummary(room)}
                        {perRoomServices.length > 0 && (
                          <ul className="flex flex-wrap gap-2">
                            {perRoomServices.map((item) => (
                              <li
                                key={item}
                                className="rounded-full bg-wash px-3 py-1 font-body text-xs text-text-muted"
                              >
                                {item}
                              </li>
                            ))}
                          </ul>
                        )}
                        <Link
                          href={detailsHref(room)}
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
            )}
          </div>
        )}

        <div className="mt-16 grid gap-12 border-t border-line pt-14 md:grid-cols-2 lg:mt-20 lg:grid-cols-3 lg:gap-16">
          {hasOfferLists && (
            <DetailGroup title={t('house.amenitiesTitle')}>
              {amenities.length > 0 && (
                <ul className="space-y-3">
                  {amenities.map((item) => (
                    <li key={item} className="flex items-start gap-3 font-body text-base text-text-main">
                      <Check size={16} className="mt-1 shrink-0 text-primary" aria-hidden />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
              {services.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {services.map((item) => (
                    <li key={item} className="rounded-full bg-wash px-3 py-1 font-body text-sm text-text-muted">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </DetailGroup>
          )}

          {hasArrival && (
            <DetailGroup title={t('house.arrivalTitle')}>
              <dl className="divide-y divide-line font-body text-base">
                {property.checkInTime && (
                  <div className="flex items-baseline justify-between gap-6 py-3 first:pt-0">
                    <dt className="text-text-muted">{t('house.checkIn')}</dt>
                    <dd className="text-text-main">{t('house.checkInFrom', { time: property.checkInTime })}</dd>
                  </div>
                )}
                {property.checkOutTime && (
                  <div className="flex items-baseline justify-between gap-6 py-3 last:pb-0">
                    <dt className="text-text-muted">{t('house.checkOut')}</dt>
                    <dd className="text-text-main">{t('house.checkOutUntil', { time: property.checkOutTime })}</dd>
                  </div>
                )}
              </dl>
              {policy && (
                <div className="space-y-2">
                  <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-text-muted">
                    {t('house.policyTitle')}
                  </p>
                  <p className="font-display text-xl text-text-main">
                    {tProperty(`rules.cancellation.${policy.toLowerCase()}Title`)}
                  </p>
                  <p className="text-pretty font-body text-sm leading-relaxed text-text-muted">
                    {tProperty(`rules.cancellation.${policy.toLowerCase()}Description`)}
                  </p>
                </div>
              )}
            </DetailGroup>
          )}

          <DetailGroup title={t('house.rulesTitle')}>
            <ul className="space-y-3">
              <RuleRow
                Icon={PawPrint}
                label={t('house.pets')}
                value={property.petsAllowed ? t('house.petsAllowed') : t('house.petsNotAllowed')}
              />
              <RuleRow
                Icon={Baby}
                label={t('house.children')}
                value={property.childrenAllowed ? t('house.childrenAllowed') : t('house.childrenNotAllowed')}
              />
              <RuleRow
                Icon={CigaretteOff}
                label={t('house.smoking')}
                value={property.smokingAllowed ? t('house.smokingAllowed') : t('house.smokingNotAllowed')}
              />
            </ul>
            {houseRules && (
              <p className="whitespace-pre-line text-pretty font-body text-sm leading-relaxed text-text-muted">
                {houseRules}
              </p>
            )}
          </DetailGroup>
        </div>
      </div>
    </section>
  )
}
