import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import {
  getNotificationPrefs,
  updateNotificationPrefs,
} from '@/domains/settings/services/settingsService'
import { notificationPrefsPatchSchema } from '@/domains/settings/validations/settingsSchema'
import { invalid } from '@/shared/lib/apiResponse'

// ─── GET /api/settings/notifications ─────────────────────────────────────────

export async function GET() {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  try {
    return NextResponse.json({ data: await getNotificationPrefs(user.id), error: null })
  } catch (error) {
    console.error('[settings/notifications/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}

// ─── PATCH /api/settings/notifications ───────────────────────────────────────

export async function PATCH(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON.' }, { status: 400 })
  }

  const parsed = notificationPrefsPatchSchema.safeParse(body)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  try {
    return NextResponse.json({ data: await updateNotificationPrefs(user.id, parsed.data), error: null })
  } catch (error) {
    console.error('[settings/notifications/PATCH]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
