import { redirect, notFound } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import Link from 'next/link'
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
      accessCode:         true,
      wifiName:           true,
      wifiPassword:       true,
      floor:              true,
      accessInstructions: true,
      contactPhone:       true,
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

  const { ownerId: _, ...propertyData } = property

  return (
    <div className="max-w-3xl mx-auto space-y-8 min-w-0">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted min-w-0">
        <Link href="/dashboard/properties" className="hover:text-primary transition-colors">
          {t('listTitle')}
        </Link>
        <span className="material-symbols-outlined text-sm shrink-0">chevron_right</span>
        <span className="text-text-main font-medium break-words">{propertyData.title}</span>
        <span className="material-symbols-outlined text-sm shrink-0">chevron_right</span>
        <span className="text-text-main font-medium break-words">{t('editBreadcrumb')}</span>
      </div>

      {/* Page title */}
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold text-text-main tracking-tight break-words">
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
