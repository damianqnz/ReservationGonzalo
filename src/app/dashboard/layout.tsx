import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import DashboardLayout from '@/shared/components/layout/DashboardLayout'

export default async function RootDashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const [unreadCount, pendingReviewsCount] = await Promise.all([
    db.notification.count({
      where: { userId: session.user.id, isRead: false },
    }),
    db.review.count({
      where: {
        isPublished: false,
        isRejected: false,
        property: session.user.role === 'OWNER' ? { ownerId: session.user.id } : {},
      },
    }),
  ])

  const tTopbar = await getTranslations('Layout.Dashboard.topbar')
  const userName = session.user.name
    ? session.user.name.split(' ').slice(0, 2).join(' ')
    : tTopbar('userFallback')

  return (
    <DashboardLayout 
      unreadCount={unreadCount} 
      pendingReviewsCount={pendingReviewsCount}
      userName={userName}
    >
      {children}
    </DashboardLayout>
  )

}
