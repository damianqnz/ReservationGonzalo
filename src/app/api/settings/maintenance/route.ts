import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { getMaintenanceMode, setMaintenanceMode } from '@/domains/settings/services/settingsService'
import { maintenanceBodySchema } from '@/domains/settings/validations/settingsSchema'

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

// ─── GET /api/settings/maintenance ───────────────────────────────────────────

export async function GET() {
  const g = await guard()
  if (g.response) return g.response

  try {
    const enabled = await getMaintenanceMode()
    return NextResponse.json({ data: { enabled }, error: null })
  } catch (error) {
    console.error('[settings/maintenance/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}

// ─── POST /api/settings/maintenance ──────────────────────────────────────────

export async function POST(req: NextRequest) {
  const g = await guard()
  if (g.response) return g.response

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON.' }, { status: 400 })
  }

  const parsed = maintenanceBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { data: null, error: parsed.error.issues[0]?.message ?? 'Invalid request.' },
      { status: 400 },
    )
  }

  try {
    const enabled = await setMaintenanceMode(parsed.data.enabled, g.userId)
    return NextResponse.json({ data: { enabled }, error: null })
  } catch (error) {
    console.error('[settings/maintenance/POST]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
