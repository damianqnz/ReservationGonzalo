import { redirect, notFound } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import Link from 'next/link'
import { ChevronRight, KeyRound } from 'lucide-react'
import AccessForm from '@/domains/property/components/AccessForm'
import { getTranslations } from 'next-intl/server'

interface PageProps {
  params: Promise<{ id: string }>
}

export default async function PropertyAccessPage({ params }: PageProps) {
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
      accessCode:         true,
      wifiName:           true,
      wifiPassword:       true,
      floor:              true,
      accessInstructions: true,
      contactPhone:       true,
      accessAutoSend:        true,
      accessSendHoursBefore: true,
    },
  })

  if (!property) notFound()

  if (session.user.role === 'OWNER' && property.ownerId !== session.user.id) {
    redirect('/dashboard/properties')
  }

  const accessData = property

  return (
    <div className="max-w-2xl mx-auto space-y-8 min-w-0">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted min-w-0">
        <Link href={`/dashboard/properties/${id}`} className="hover:text-primary transition-colors break-words">
          {accessData.title}
        </Link>
        <ChevronRight aria-hidden="true" size={14} className="shrink-0" />
        <span className="text-text-main font-medium break-words">{t('accessTitle')}</span>
      </div>

      {/* Title */}
      <div className="min-w-0">
        <h1 className="font-display text-3xl text-text-main tracking-tight flex flex-wrap items-center gap-3">
          <KeyRound aria-hidden="true" size={26} className="shrink-0 text-primary" />
          <span className="min-w-0 break-words">{t('accessTitle')}</span>
        </h1>
        <p className="text-text-muted mt-1 break-words">
          {t('accessSubtitle', { title: accessData.title })}
        </p>
      </div>

      {/* Form */}
      <div className="bg-surface rounded-xl shadow-sm border border-line p-4 sm:p-8">
        <AccessForm property={accessData} />
      </div>
    </div>
  )
}
