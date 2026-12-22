import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { updateOwnerProfile } from '@/domains/settings/services/settingsService'
import { profileBodySchema } from '@/domains/settings/validations/settingsSchema'
import { invalid } from '@/shared/lib/apiResponse'

// ─── PATCH /api/settings/profile ─────────────────────────────────────────────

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

  const parsed = profileBodySchema.safeParse(body)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  try {
    const profile = await updateOwnerProfile(user.id, parsed.data)
    return NextResponse.json({ data: profile, error: null })
  } catch (error) {
    console.error('[settings/profile/PATCH]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
