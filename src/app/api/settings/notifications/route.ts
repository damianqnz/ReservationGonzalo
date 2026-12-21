import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import {
  getNotificationPrefs,
  updateNotificationPrefs,
} from '@/domains/settings/services/settingsService'
import { notificationPrefsPatchSchema } from '@/domains/settings/validations/settingsSchema'

async function guard() {
  const session = await auth()
  if (!session?.user) {
    return { response: NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 }) }
  }
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') {
    return { response: NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 }) }
  }
  return { userId: session.user.id }
}

// ─── GET /api/settings/notifications ─────────────────────────────────────────

export async function GET() {
  const g = await guard()
  if (g.response) return g.response

  try {
    return NextResponse.json({ data: await getNotificationPrefs(g.userId), error: null })
  } catch (error) {
    console.error('[settings/notifications/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}

// ─── PATCH /api/settings/notifications ───────────────────────────────────────

export async function PATCH(req: NextRequest) {
  const g = await guard()
  if (g.response) return g.response

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON.' }, { status: 400 })
  }

  const parsed = notificationPrefsPatchSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { data: null, error: parsed.error.issues[0]?.message ?? 'Invalid request.' },
      { status: 400 },
    )
  }

  try {
    return NextResponse.json({ data: await updateNotificationPrefs(g.userId, parsed.data), error: null })
  } catch (error) {
    console.error('[settings/notifications/PATCH]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
