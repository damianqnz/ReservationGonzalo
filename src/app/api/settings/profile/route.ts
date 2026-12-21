import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { updateOwnerProfile } from '@/domains/settings/services/settingsService'
import { profileBodySchema } from '@/domains/settings/validations/settingsSchema'

// ─── PATCH /api/settings/profile ─────────────────────────────────────────────

export async function PATCH(req: NextRequest) {
  const session = await auth()
  if (!session?.user) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }
  if (session.user.role !== 'OWNER' && session.user.role !== 'ADMIN') {
    return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON.' }, { status: 400 })
  }

  const parsed = profileBodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { data: null, error: parsed.error.issues[0]?.message ?? 'Invalid request.' },
      { status: 400 },
    )
  }

  try {
    const profile = await updateOwnerProfile(session.user.id, parsed.data)
    return NextResponse.json({ data: profile, error: null })
  } catch (error) {
    console.error('[settings/profile/PATCH]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
