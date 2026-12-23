import { NextRequest, NextResponse } from 'next/server'
import { assertPropertyAccess, assertRoomAccess, requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { blockDatesSchema } from '@/domains/calendar/validations/calendarSchema'
import { invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'

// ─── Helper ───────────────────────────────────────────────────────────────────

function eachDateInRange(startStr: string, endStr: string): Date[] {
  const dates: Date[] = []
  const cursor = new Date(startStr + 'T00:00:00Z')
  const end    = new Date(endStr   + 'T00:00:00Z')
  if (end < cursor) return dates
  while (cursor <= end) {
    dates.push(new Date(cursor))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

// ─── POST /api/calendar/block — block a date range for a property or room ─────

export async function POST(req: NextRequest) {
  // Everything runs inside the try, ownership checks included: a DB error is a { data, error } 500
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response
    const { user } = guard

    let body: unknown
    try { body = await req.json() } catch {
      return NextResponse.json({ data: null, error: 'Invalid JSON.' }, { status: 400 })
    }

    const result = blockDatesSchema.safeParse(body)
    if (!result.success) {
      return invalid(result.error)
    }

    const { propertyId, startDate, endDate, reason, roomId } = result.data

    if (endDate < startDate) {
      return NextResponse.json(
        { data: null, error: 'endDate must be on or after startDate.' },
        { status: 400 },
      )
    }

    const propertyAccess = await assertPropertyAccess(user, propertyId)
    if (!propertyAccess.ok) return propertyAccess.response

    if (roomId) {
      const roomAccess = await assertRoomAccess(user, roomId)
      // The room must also belong to the property named in the request
      if (!roomAccess.ok || roomAccess.room.propertyId !== propertyId) {
        return NextResponse.json({ data: null, error: 'Room not found.' }, { status: 404 })
      }
    }

    const dates = eachDateInRange(startDate, endDate)

    let count = 0
    if (roomId) {
      const created = await db.roomBlockedDate.createMany({
        data:           dates.map((d) => ({ roomId, date: d, reason: reason ?? null })),
        skipDuplicates: true,
      })
      count = created.count
    } else {
      const created = await db.blockedDate.createMany({
        data:           dates.map((d) => ({ propertyId, date: d, reason: reason ?? null })),
        skipDuplicates: true,
      })
      count = created.count
    }

    return NextResponse.json({ data: { count }, error: null }, { status: 201 })
  } catch (error) {
    logError('calendar/block:POST', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
