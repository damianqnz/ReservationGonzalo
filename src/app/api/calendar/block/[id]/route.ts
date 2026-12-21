import { NextRequest, NextResponse } from 'next/server'
import { assertBlockedDateAccess, requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'

/** DELETE /api/calendar/block/[id]?type=property|room */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  const { id } = await params
  const type = new URL(req.url).searchParams.get('type') === 'room' ? 'room' : 'property'

  const access = await assertBlockedDateAccess(guard.user, id, type)
  if (!access.ok) return access.response

  try {
    if (type === 'room') {
      await db.roomBlockedDate.delete({ where: { id } })
    } else {
      await db.blockedDate.delete({ where: { id } })
    }
    return NextResponse.json({ data: { id }, error: null })
  } catch (error) {
    console.error('[calendar/block/[id]/DELETE]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
