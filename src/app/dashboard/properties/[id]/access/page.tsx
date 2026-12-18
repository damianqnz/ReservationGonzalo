import { redirect, notFound } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import Link from 'next/link'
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
    },
  })

  if (!property) notFound()

  if (session.user.role === 'OWNER' && property.ownerId !== session.user.id) {
    redirect('/dashboard/properties')
  }

  const { ownerId: _, ...accessData } = property

  return (
    <div className="max-w-2xl mx-auto space-y-8">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-text-muted">
        <Link href="/dashboard/properties" className="hover:text-primary transition-colors">
          {t('listTitle')}
        </Link>
        <span className="material-symbols-outlined text-sm">chevron_right</span>
        <span className="text-text-main font-medium">{accessData.title}</span>
        <span className="material-symbols-outlined text-sm">chevron_right</span>
        <span className="text-text-main font-medium">{t('accessTitle')}</span>
      </div>

      {/* Title */}
      <div>
        <h1 className="text-3xl font-extrabold text-text-main tracking-tight flex items-center gap-3">
          <span className="material-symbols-outlined text-primary text-3xl">key</span>
          {t('accessTitle')}
        </h1>
        <p className="text-text-muted mt-1">
          {t('accessSubtitle', { title: accessData.title })}
        </p>
      </div>

      {/* Form */}
      <div className="bg-surface rounded-xl shadow-sm border border-white/10 p-8">
        <AccessForm property={accessData} />
      </div>
    </div>
  )
}
