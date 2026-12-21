import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { getMaintenanceMode, getNotificationPrefs } from '@/domains/settings/services/settingsService'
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

  const [prefs, maintenance] = await Promise.all([
    getNotificationPrefs(session.user.id),
    getMaintenanceMode(),
  ])

  return (
    <SettingsClient
      user={user}
      initialEmailNotifications={prefs.email}
      initialMaintenance={maintenance}
    />
  )
}
