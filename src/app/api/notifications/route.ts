import { NextRequest } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { fail, ok } from '@/shared/lib/apiResponse'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { listNotifications, getUnreadCount } from '@/domains/notification/services/notificationService'

// ─── GET /api/notifications ───────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const { searchParams } = req.nextUrl
  const unreadOnly = searchParams.get('unreadOnly') === 'true'
  // `limit` is the legacy page size (topbar); `pageSize` wins when both are sent
  const { page, pageSize, skip } = parsePagination(
    {
      page:     searchParams.get('page'),
      pageSize: searchParams.get('pageSize') ?? searchParams.get('limit'),
    },
    { defaultSize: 20, maxSize: 100 },
  )

  try {
    if (unreadOnly) {
      const unreadCount = await getUnreadCount(user.id)
      return ok({ unreadCount })
    }

    const { items, unreadCount, total } = await listNotifications(user.id, { skip, take: pageSize })
    return ok({ items, unreadCount, page, pageSize, hasMore: skip + items.length < total })
  } catch (error) {
    console.error('[notifications/GET]', error)
    return fail('An unexpected error occurred.', 500)
  }
}
