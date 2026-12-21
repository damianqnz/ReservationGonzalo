import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { listNotifications } from '@/domains/notification/services/notificationService'
import NotificationsClient from '@/domains/notification/components/NotificationsClient'
import { getTranslations } from 'next-intl/server'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 20

export default async function NotificationsPage() {
  const t = await getTranslations('Dashboard.notifications')
  const session = await auth()
  if (!session?.user) redirect('/login')
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') {
    redirect('/dashboard')
  }

  // Load first page server-side for fast initial render (+1 row to know if more exist)
  const { items: fetched, unreadCount } = await listNotifications(session.user.id, PAGE_SIZE + 1)
  const items = fetched.slice(0, PAGE_SIZE)

  const serialized = items.map((n) => ({
    ...n,
    createdAt: n.createdAt.toISOString(),
  }))

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold text-text-main tracking-tight">
          {t('title')}
        </h1>
        <p className="text-text-muted mt-1">
          {t('subtitle')}
        </p>
      </div>

      <NotificationsClient
        initialItems={serialized}
        initialUnread={unreadCount}
        initialHasMore={fetched.length > PAGE_SIZE}
        pageSize={PAGE_SIZE}
      />
    </div>
  )
}
