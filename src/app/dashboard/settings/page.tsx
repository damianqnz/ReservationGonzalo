import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { loadSettingsState } from './loadSettings'
import SettingsClient from './SettingsClient'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: {
      name: true,
      email: true,
      image: true,
      createdAt: true,
    },
  })

  if (!user) redirect('/login')

  const { prefs, maintenance, maintenanceFailed } = await loadSettingsState(session.user.id)
  const t = await getTranslations('Dashboard.settings')

  return (
    <>
      {maintenanceFailed && (
        <p role="alert" className="mb-6 rounded-lg border border-line bg-surface px-4 py-3 text-sm font-medium text-primary">
          {t('loadError')}
        </p>
      )}
      <SettingsClient
        user={user}
        initialEmailNotifications={prefs.email}
        initialMaintenance={maintenance}
      />
    </>
  )
}
