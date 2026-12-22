import { NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { markAllAsRead } from '@/domains/notification/services/notificationService'

// ─── PATCH /api/notifications/read-all ───────────────────────────────────────

export async function PATCH() {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  try {
    const updated = await markAllAsRead(user.id)
    return NextResponse.json({ data: { updated }, error: null }, { status: 200 })
  } catch (error) {
    console.error('[notifications/read-all/PATCH]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
