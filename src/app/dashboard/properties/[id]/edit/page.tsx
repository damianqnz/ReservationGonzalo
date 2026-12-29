import { redirect, notFound } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import PropertyEditForm from '@/domains/property/components/PropertyEditForm'
import { getTranslations } from 'next-intl/server'

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function PropertyEditPage({ params }: PageProps) {
  const t = await getTranslations('Dashboard.properties')
  const session = await auth()
  if (!session?.user) redirect('/login')

  const { id } = await params

  const property = await db.property.findUnique({
    where: { id },
    select: {
      id:                 true,
      ownerId:            true,
      title:              true,
      description:        true,
      address:            true,
      city:               true,
      zipCode:            true,
      pricePerNight:      true,
      cleaningFee:        true,
      securityDeposit:    true,
      checkInTime:        true,
      checkOutTime:       true,
      cancellationPolicy: true,
      minNights:          true,
      maxNights:          true,
      maxGuests:          true,
      bedrooms:           true,
      bathrooms:          true,
      beds:               true,
      hasRooms:           true,
      bedsConfig:         true,
      bathroomType:       true,
      services:           true,
      latitude:           true,
      longitude:          true,
      // New fields from COMMIT 1
      arrivalType:        true,
      floors:             true,
      hasElevator:        true,
      towelsIncluded:     true,
      petsAllowed:        true,
      childrenAllowed:    true,
      smokingAllowed:     true,
      spaceDescription:   true,
      accessInfo:         true,
      interactionInfo:    true,
      additionalInfo:     true,
      parkingInfo:        true,
      extraServices:      true,
      houseRules:         true,
      cancellationDays:   true,
      licenseNumber:      true,
      hostDescription:    true,
      airbnbUrl:          true,
      bookingUrl:         true,
    },
  })

  if (!property) notFound()

  // OWNER can only edit their own properties
  if (session.user.role === 'OWNER' && property.ownerId !== session.user.id) {
    redirect('/dashboard/properties')
  }

  const propertyData = property

  return (
    <div className="max-w-3xl mx-auto space-y-8 min-w-0">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted min-w-0">
        <Link href={`/dashboard/properties/${id}`} className="hover:text-primary transition-colors break-words">
          {propertyData.title}
        </Link>
        <ChevronRight aria-hidden="true" size={14} className="shrink-0" />
        <span className="text-text-main font-medium break-words">{t('editBreadcrumb')}</span>
      </div>

      {/* Page title */}
      <div className="min-w-0">
        <h1 className="font-display text-3xl text-text-main tracking-tight break-words">
          {t('editTitle')}
        </h1>
        <p className="text-text-muted mt-1">
          {t('editSubtitle')}
        </p>
      </div>

      {/* Form */}
      <div className="bg-surface rounded-xl shadow-sm border border-line p-4 sm:p-8">
        <PropertyEditForm property={propertyData} />
      </div>
    </div>
  )
}
