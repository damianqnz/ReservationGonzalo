import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { deleteCalendarSync, syncExternalCalendar, unreadableWarning } from '@/domains/calendar/services/icalService'
import { importICalSchema } from '@/domains/calendar/validations/calendarSchema'
import { SafeFetchError, assertPublicHttpsUrl, redactUrls } from '@/domains/calendar/lib/safeFetch'
import { fail, invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'

/**
 * Maps a SafeFetchError to an HTTP status (R3-001/R3-005): policy violations
 * are 400 (the sync can never run); transport errors keep the sync row and
 * surface as 504 (timeout) or 502 with the message from the error.
 */
function statusForSafeFetchError(error: SafeFetchError): number {
  if (error.code === 'policy') return 400
  if (error.code === 'timeout') return 504
  return 502
}

/**
 * POST /api/ical/import
 * Auth: OWNER / ADMIN
 * Creates or updates an ICalSync record and runs a first sync immediately.
 */
export async function POST(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const body = await req.json().catch(() => null)
  const parsed = importICalSchema.safeParse(body)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  const { propertyId, roomId = null, source, icalUrl } = parsed.data

  const property = await db.property.findUnique({
    where: { id: propertyId },
    select: { ownerId: true },
  })
  if (!property) {
    return NextResponse.json({ data: null, error: 'Property not found.' }, { status: 404 })
  }
  if (user.role !== 'ADMIN' && property.ownerId !== user.id) {
    return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
  }

  // The room must belong to the property the caller owns
  if (roomId) {
    const room = await db.room.findFirst({
      where: { id: roomId, propertyId },
      select: { id: true },
    })
    if (!room) {
      return NextResponse.json({ data: null, error: 'Room not found.' }, { status: 404 })
    }
  }

  // SSRF guard: https only, public hosts only (re-checked on every redirect hop)
  try {
    await assertPublicHttpsUrl(icalUrl)
  } catch (error) {
    if (error instanceof SafeFetchError) {
      // Nothing was created yet: nothing to delete
      return fail(error.message, statusForSafeFetchError(error))
    }
    throw error
  }

  let createdId: string | null = null
  try {
    // "Sync now" posts a connected calendar again: reuse its record
    const connected = await db.iCalSync.findFirst({
      where: { propertyId, roomId, icalUrl },
      select: { id: true, source: true },
    })
    // Blocked nights are owned by name, so two feeds cannot share one on the same target
    if (!connected && (await db.iCalSync.findFirst({ where: { propertyId, roomId, source }, select: { id: true } }))) {
      return fail('A calendar with this name is already connected here. Use another name or remove the old one.', 409)
    }

    const sync = connected ?? (await db.iCalSync.create({
      data: { propertyId, roomId, source, icalUrl },
    }))
    if (!connected) createdId = sync.id

    const result = await syncExternalCalendar(
      propertyId,
      roomId,
      icalUrl,
      connected?.source ?? source,
      sync.id,
    )

    return NextResponse.json({
      data: {
        syncId: sync.id,
        syncedDates: result.syncedDates,
        ...(result.unreadable > 0 && { warning: unreadableWarning(result.unreadable) }),
      },
      error: null,
    }, { status: connected ? 200 : 201 })
  } catch (error) {
    if (error instanceof SafeFetchError) {
      // Only a policy violation (scheme, port, private address, redirect rule)
      // means the sync can never run: delete the fresh row. Transient errors
      // (timeout, size abort, DNS, non-2xx remote) keep the row and surface as
      // 502 / 504 so the next cron run can retry (R3-001, R3-005).
      if (error.code === 'policy' && createdId) {
        await db.iCalSync.delete({ where: { id: createdId } }).catch((e: unknown) => logError('[ical/import/POST] cleanup', e))
      }
      logError('[ical/import/POST]', redactUrls(error), { source })
      return fail(error.message, statusForSafeFetchError(error))
    }
    // Database errors can echo the arguments, feed URL included
    logError('[ical/import/POST]', redactUrls(error), { source })
    return fail('An unexpected error occurred.', 500)
  }
}

/**
 * DELETE /api/ical/import?syncId=...
 * Auth: OWNER / ADMIN
 * Removes an ICalSync record and the blocked dates only that calendar reported.
 */
export async function DELETE(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const syncId = new URL(req.url).searchParams.get('syncId')
  if (!syncId) {
    return NextResponse.json({ data: null, error: 'syncId is required.' }, { status: 400 })
  }

  try {
    const sync = await db.iCalSync.findUnique({
      where: { id: syncId },
      select: { id: true, propertyId: true, roomId: true, source: true, property: { select: { ownerId: true } } },
    })
    if (!sync) {
      return NextResponse.json({ data: null, error: 'Sync not found.' }, { status: 404 })
    }
    if (user.role !== 'ADMIN' && sync.property.ownerId !== user.id) {
      return NextResponse.json({ data: null, error: 'Forbidden.' }, { status: 403 })
    }

    await deleteCalendarSync(sync)

    return NextResponse.json({ data: { id: syncId }, error: null })
  } catch (error) {
    logError('[ical/import/DELETE]', error)
    return fail('An unexpected error occurred.', 500)
  }
}
