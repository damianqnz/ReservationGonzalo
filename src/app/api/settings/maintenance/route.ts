import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { getMaintenanceMode, setMaintenanceMode } from '@/domains/settings/services/settingsService'
import { maintenanceBodySchema } from '@/domains/settings/validations/settingsSchema'
import { invalid } from '@/shared/lib/apiResponse'

// ─── GET /api/settings/maintenance ───────────────────────────────────────────

export async function GET() {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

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
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON.' }, { status: 400 })
  }

  const parsed = maintenanceBodySchema.safeParse(body)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  try {
    const enabled = await setMaintenanceMode(parsed.data.enabled, user.id)
    return NextResponse.json({ data: { enabled }, error: null })
  } catch (error) {
    console.error('[settings/maintenance/POST]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
