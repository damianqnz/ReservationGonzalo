import { NextRequest, NextResponse } from 'next/server'
import { assertBlockedDateAccess, requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

/** DELETE /api/calendar/block/[id]?type=property|room */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // Ownership checks run inside the try: a DB error is a { data, error } 500, not an escaped throw
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const { id } = await params
    const type = new URL(req.url).searchParams.get('type') === 'room' ? 'room' : 'property'

    const access = await assertBlockedDateAccess(guard.user, id, type)
    if (!access.ok) return access.response

    if (type === 'room') {
      await db.roomBlockedDate.delete({ where: { id } })
    } else {
      await db.blockedDate.delete({ where: { id } })
    }
    return NextResponse.json({ data: { id }, error: null })
  } catch (error) {
    logError('calendar/block/[id]:DELETE', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
