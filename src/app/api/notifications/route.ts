import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { listNotifications, getUnreadCount } from '@/domains/notification/services/notificationService'

// ─── GET /api/notifications ───────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') {
    return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
  }

  const { searchParams } = req.nextUrl
  const unreadOnly = searchParams.get('unreadOnly') === 'true'
  // `limit` is the legacy page size (topbar); `pageSize` wins when both are sent
  const { page, pageSize } = parsePagination(
    {
      page:     searchParams.get('page'),
      pageSize: searchParams.get('pageSize') ?? searchParams.get('limit'),
    },
    { defaultSize: 20, maxSize: 100 },
  )

  try {
    if (unreadOnly) {
      const unreadCount = await getUnreadCount(session.user.id)
      return NextResponse.json({ data: { unreadCount }, error: null }, { status: 200 })
    }

    // The service only takes a limit: read up to the end of the requested page
    // plus one row to know whether another page exists, then slice the page.
    const { items, unreadCount } = await listNotifications(session.user.id, page * pageSize + 1)
    const data = {
      items:       items.slice((page - 1) * pageSize, page * pageSize),
      unreadCount,
      page,
      pageSize,
      hasMore:     items.length > page * pageSize,
    }
    return NextResponse.json({ data, error: null }, { status: 200 })
  } catch (error) {
    console.error('[notifications/GET]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
