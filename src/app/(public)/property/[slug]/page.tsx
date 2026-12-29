import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { PropertyStatus } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import {
  getOfferableUnits,
  getUnavailableDates,
  getUnavailableDatesForRoom,
} from '@/domains/booking/services/availabilityService'
import { parseGuestParams } from '@/domains/booking/lib/guestBreakdown'
import { nightsBetween } from '@/shared/utils/date'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import { absoluteUrl, isoCountry, safeJson } from '@/shared/utils/jsonLd'
import {
  PricingRangeError,
  quoteStay,
  SeasonMinNightsError,
  type StayQuote,
} from '@/domains/pricing/services/pricingService'
import { MAX_STAY_NIGHTS } from '@/domains/pricing/validations/pricingSchema'
import { calendarDay } from '@/domains/booking/validations/bookingSchema'
import { getPublishedReviewsForProperty } from '@/domains/review/services/reviewService'
import { amenityLabel } from '@/domains/property/lib/amenities'
import { getCategoryLabel } from '@/shared/utils/imageCategories'
import PropertyDetailsClient, { type StayLimit } from '@/domains/property/components/PropertyDetailsClient'
import { resolveLocale } from '@/i18n/config'

/** Stored JSON string arrays (dashboard checklists); anything else yields []. */
function parseStringList(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{
    checkIn?: string
    checkOut?: string
    guests?: string
    adults?: string
    children?: string
    roomId?: string | string[]
  }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations('Property.metadata')
  const { slug } = await params
  const property = await db.property.findUnique({
    where: { slug, status: PropertyStatus.ACTIVE },
    select: { title: true, description: true },
  })
  if (!property) return { title: t('notFound') }
  return {
    title: property.title,
    description: property.description.slice(0, 160),
  }
}

/**
 * Public property details page.
 * Fetches real data from DB, calculates pricing if dates provided,
 * and delegates rendering to the client component.
 */
export default async function PropertyPage({ params, searchParams }: Props) {
  const { slug } = await params
  const {
    checkIn: checkInStr,
    checkOut: checkOutStr,
    guests: guestsStr,
    adults: adultsStr,
    children: childrenStr,
    roomId,
  } = await searchParams

  const property = await db.property.findUnique({
    where: { slug, status: PropertyStatus.ACTIVE },
    select: {
      id: true,
      title: true,
      slug: true,
      description: true,
      type: true,
      address: true,
      city: true,
      country: true,
      maxGuests: true,
      bedrooms: true,
      bathrooms: true,
      beds: true,
      area: true,
      pricePerNight: true,
      cleaningFee: true,
      securityDeposit: true,
      currency: true,
      checkInTime: true,
      checkOutTime: true,
      cancellationPolicy: true,
      minNights: true,
      maxNights: true,
      airbnbUrl: true,
      bookingUrl: true,
      hasRooms: true,
      latitude: true,
      longitude: true,
      floors: true,
      hasElevator: true,
      towelsIncluded: true,
      arrivalType: true,
      petsAllowed: true,
      childrenAllowed: true,
      smokingAllowed: true,
      bedsConfig: true,
      bathroomType: true,
      services: true,
      licenseNumber: true,
      hostDescription: true,
      spaceDescription: true,
      accessInfo: true,
      interactionInfo: true,
      additionalInfo: true,
      parkingInfo: true,
      extraServices: true,
      houseRules: true,
      cancellationDays: true,
      rooms: {
        where: { status: "ACTIVE" },
        orderBy: { order: "asc" },
        include: {
          images: {
            orderBy: { order: "asc" },
            select: { url: true, publicId: true, alt: true, order: true, isCover: true, category: true },
          },
        },
      },
      images: {
        select: { id: true, url: true, publicId: true, alt: true, order: true, isCover: true, category: true },
        orderBy: { order: "asc" },
      },
      amenities: {
        select: {
          amenity: { select: { name: true, icon: true } },
        },
      },
      owner: { select: { id: true, name: true, image: true, createdAt: true } },
      pricingRules: {
        select: { type: true, value: true, isPercentage: true },
      },
    },
  });

  if (!property) notFound()

  // ─── Parse search params ────────────────────────────────────────────────────
  let checkIn: Date | undefined
  let checkOut: Date | undefined
  let nights: number | undefined

  // S5: adults/children params win; legacy URLs with only `guests` are all adults.
  const group = parseGuestParams({ guests: guestsStr, adults: adultsStr, children: childrenStr })
  const guests = group?.total
  const adults = group?.adults
  const children = group?.children ?? 0

  // An impossible or inverted range is ignored whole, never shifted to another day.
  const day = calendarDay('Invalid date')
  if (day.safeParse(checkInStr).success && day.safeParse(checkOutStr).success) {
    const from = new Date(checkInStr!)
    const to = new Date(checkOutStr!)
    if (to > from) {
      checkIn = from
      checkOut = to
      nights = nightsBetween(from, to)
    }
  }

  // S3: use the single offerability rule to decide which units fit the stay/group.
  const offerableUnits = await getOfferableUnits(
    db,
    property.id,
    checkIn ?? null,
    checkOut ?? null,
    guests ?? null,
    children,
  )
  const offerableUnitIds = new Set(
    offerableUnits
      .map((unit) => unit.id)
      .filter((id): id is string => id !== null),
  )
  const offerableRoomIds = property.hasRooms
    ? property.rooms.filter((room) => offerableUnitIds.has(room.id)).map((room) => room.id)
    : []
  const initialRoomId = offerableRoomIds.find((id) => id === roomId)
  const propertyOfferable = !property.hasRooms && offerableUnits.length > 0

  // S4: one server-side price per bookable unit; the client only picks which one to show.
  const quotes: Record<string, StayQuote> = {}
  // Why a stay cannot be booked, per unit; "property" also holds the limit of the whole property.
  const stayLimits: Record<string, StayLimit> = {}
  if (nights !== undefined && nights < property.minNights) {
    stayLimits.property = { kind: 'min', nights: property.minNights }
  } else if (nights !== undefined && nights > property.maxNights) {
    stayLimits.property = { kind: 'max', nights: property.maxNights }
  }
  if (checkIn && checkOut) {
    const units = property.hasRooms ? offerableRoomIds : propertyOfferable ? ['property'] : []
    await Promise.all(
      units.map(async (unit) => {
        try {
          quotes[unit] = await quoteStay(property.id, property.hasRooms ? unit : null, checkIn, checkOut)
        } catch (error) {
          if (error instanceof SeasonMinNightsError) {
            stayLimits[unit] = { kind: 'min', nights: error.minNights }
          } else if (error instanceof PricingRangeError && nights! > MAX_STAY_NIGHTS) {
            stayLimits[unit] = { kind: 'max', nights: MAX_STAY_NIGHTS }
          } else {
            console.error('[PropertyPage/quote]', error)
          }
        }
      }),
    )
  }

  // Dates only: the picker never learns why a night is taken or by whom
  const unitKeys = ['property', ...(property.hasRooms ? property.rooms.map((room) => room.id) : [])]
  const unavailableDates = Object.fromEntries(
    await Promise.all(
      unitKeys.map(async (key) => {
        const dates = await (key === 'property'
          ? getUnavailableDates(property.id)
          : getUnavailableDatesForRoom(key))
        return [key, dates.map((date) => date.toISOString().slice(0, 10))] as const
      }),
    ),
  )

  const reviews = await getPublishedReviewsForProperty(property.id, null)
  const avgRating =
    reviews.length > 0
      ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10) / 10
      : null

  const locale = resolveLocale(await getLocale())
  const servicesCatalog = await getTranslations('Dashboard.room.services')
  const serviceLabels = (servicesCatalog.raw('serviceLabels') ?? {}) as Record<string, string>
  const serviceList = (raw: string | null) =>
    parseStringList(raw).map((value) => serviceLabels[value] ?? value)

  // Resolve Cloudinary URLs server-side (backward compat: Unsplash images use url as-is)
  const resolvedImages = property.images.map((img) => ({
    ...img,
    url: resolveImageUrl(img, { width: 1200 }),
    category: img.category || 'OUTRO', // fallback for TS safety
  }))
  const resolvedRooms = property.rooms.map((room) => ({
    ...room,
    services: serviceList(room.services),
    images: room.images.map((img) => ({
      ...img,
      url: resolveImageUrl(img, { width: 800 }),
      category: img.category || 'OUTRO',
    })),
  }))

  // Serialize Date objects — Next.js passes props as JSON to client components
  const serializedReviews = reviews.map(({ checkIn: stayStart, stayDate, ...review }) => ({
    ...review,
    date: (stayStart ?? stayDate)?.toISOString() ?? null,
  }))
  const serializedOwner = {
    ...property.owner,
    createdAt: property.owner.createdAt.toISOString(),
  }

  // ─── Schema.org metadata ───────────────────────────────────────────────────
  const country = isoCountry(property.country)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Accommodation',
    name: property.title,
    description: property.description,
    address: {
      '@type': 'PostalAddress',
      addressLocality: property.city,
      ...(country ? { addressCountry: country } : {}),
      streetAddress: property.address,
    },
    image: resolvedImages.map((img) => ({
      '@type': 'ImageObject',
      url: absoluteUrl(img.url),
      name: `${property.title} — ${getCategoryLabel(img.category, locale)}`,
      description: img.alt || property.title,
      representativeOfPage: img.isCover,
    })),
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJson(jsonLd) }}
      />
      <PropertyDetailsClient
        property={{
          ...property,
          owner: serializedOwner,
          images: resolvedImages,
          rooms: resolvedRooms,
          services: [
            ...new Set([
              ...property.amenities.map((a) => amenityLabel(a.amenity.name, locale)),
              ...serviceList(property.services),
            ]),
          ],
          reviews: serializedReviews,
          avgRating,
          reviewCount: reviews.length,
          lat: property.latitude ?? null,
          lng: property.longitude ?? null,
          pricingRules: property.pricingRules,
        }}
        checkIn={checkIn?.toISOString()}
        checkOut={checkOut?.toISOString()}
        guests={guests}
        adults={adults}
        childCount={group ? children : undefined}
        nights={nights}
        quotes={quotes}
        stayLimits={stayLimits}
        offerableRoomIds={offerableRoomIds}
        propertyOfferable={propertyOfferable}
        initialRoomId={initialRoomId}
        unavailableDates={unavailableDates}
      />
    </>
  )
}
