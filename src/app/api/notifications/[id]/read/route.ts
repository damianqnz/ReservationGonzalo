import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/shared/lib/authz'
import { markAsRead } from '@/domains/notification/services/notificationService'
import { db } from '@/shared/lib/db'

// ─── PATCH /api/notifications/[id]/read ──────────────────────────────────────

export async function PATCH(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireSession()
  if (!guard.ok) return guard.response
  const { user } = guard

  const { id } = await params

  // Verify ownership before marking as read
  const notification = await db.notification.findUnique({
    where: { id },
    select: { userId: true },
  })

  if (!notification) {
    return NextResponse.json({ data: null, error: 'Not found.' }, { status: 404 })
  }
  if (notification.userId !== user.id) {
    return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
  }

  try {
    const updated = await markAsRead(id)
    return NextResponse.json({ data: updated, error: null }, { status: 200 })
  } catch (error) {
    console.error('[notifications/[id]/read/PATCH]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
