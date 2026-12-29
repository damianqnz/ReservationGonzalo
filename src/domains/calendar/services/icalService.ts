import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { parseICalFeed, generateICalFeed, expandEventsToDates } from '@/domains/calendar/lib/ical'
import type { BookingForICal, BlockedDateForICal } from '@/domains/calendar/lib/ical'
import type { SyncResult } from '@/domains/calendar/types'
import { RemoteFeedError, redactUrls, safeFetchText } from '@/domains/calendar/lib/safeFetch'
import { getBlockingEventsForICal } from '@/domains/booking/services/availabilityService'

const BASE_URL = process.env.NEXTAUTH_URL ?? 'http://localhost:3000'

// ─── getICalUrl ───────────────────────────────────────────────────────────────

/**
 * Returns the public .ics export URL for a property or room.
 */
export function getICalUrl(propertyId: string, roomId?: string | null): string {
  if (roomId) {
    return `${BASE_URL}/api/ical/room/${roomId}`
  }
  return `${BASE_URL}/api/ical/${propertyId}`
}

// ─── generatePropertyICalFeed ─────────────────────────────────────────────────

/**
 * Fetches bookings and blocked dates for a property (or room) and returns
 * a valid RFC 5545 .ics string.
 */
export async function generatePropertyICalFeed(
  propertyId: string,
  roomId?: string | null,
): Promise<string> {
  const [property, events] = await Promise.all([
    db.property.findUnique({
      where: { id: propertyId },
      select: { title: true },
    }),
    getBlockingEventsForICal(db, propertyId, roomId ?? null),
  ])

  const bookings: BookingForICal[] = events.bookings
  const blocked: BlockedDateForICal[] = events.blockedDates.map((date) => ({ date }))

  return generateICalFeed(bookings, blocked, property?.title ?? 'Propriedade')
}

// ─── Imported block ownership ─────────────────────────────────────────────────

// One row exists per night, so its reason lists every calendar that reports it:
// "Sync: Airbnb + Booking". A night is freed only when no calendar claims it.
const SYNC_PREFIX = 'Sync: '
const OWNER_SEPARATOR = ' + '

function syncOwner(source: string): string {
  return source.replaceAll(OWNER_SEPARATOR, ' & ')
}

/**
 * Replaces the nights `source` claims on a room, or on the property when roomId is
 * null. With `keep`, nights are only added: the list may be incomplete.
 */
async function replaceSyncClaims(
  tx: Prisma.TransactionClient,
  { propertyId, roomId }: { propertyId: string; roomId: string | null },
  source: string,
  dates: Date[],
  { keep = false }: { keep?: boolean } = {},
): Promise<void> {
  // Same key as booking creation: claims are read and rewritten one writer at a time
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${propertyId}))`

  const query = {
    where: { ...(roomId ? { roomId } : { propertyId }), reason: { startsWith: SYNC_PREFIX } },
    select: { id: true, date: true, reason: true },
  }
  const rows = roomId
    ? await tx.roomBlockedDate.findMany(query)
    : await tx.blockedDate.findMany(query)

  const owner = syncOwner(source)
  const wanted = new Map(dates.map((date) => [date.getTime(), date]))
  const released: string[] = []
  const reowned = new Map<string, string[]>()

  for (const row of rows) {
    const reason = row.reason as string
    const owners = reason.slice(SYNC_PREFIX.length).split(OWNER_SEPARATOR)
    const others = owners.filter((o) => o !== owner)
    const claimed = wanted.delete(row.date.getTime())
    let next = owners
    if (claimed && !owners.includes(owner)) next = [...owners, owner]
    if (!claimed && !keep) next = others

    if (next.length === 0) {
      released.push(row.id)
      continue
    }
    const nextReason = SYNC_PREFIX + next.join(OWNER_SEPARATOR)
    if (nextReason !== reason) reowned.set(nextReason, [...(reowned.get(nextReason) ?? []), row.id])
  }

  const created = Array.from(wanted.values(), (date) => ({ date, reason: SYNC_PREFIX + owner }))

  if (roomId) {
    if (released.length) await tx.roomBlockedDate.deleteMany({ where: { id: { in: released } } })
    for (const [reason, ids] of reowned) {
      await tx.roomBlockedDate.updateMany({ where: { id: { in: ids } }, data: { reason } })
    }
    // skipDuplicates leaves manual and whole-house blocks on the same night untouched
    if (created.length) {
      await tx.roomBlockedDate.createMany({
        data: created.map((c) => ({ ...c, roomId })),
        skipDuplicates: true,
      })
    }
  } else {
    if (released.length) await tx.blockedDate.deleteMany({ where: { id: { in: released } } })
    for (const [reason, ids] of reowned) {
      await tx.blockedDate.updateMany({ where: { id: { in: ids } }, data: { reason } })
    }
    if (created.length) {
      await tx.blockedDate.createMany({
        data: created.map((c) => ({ ...c, propertyId })),
        skipDuplicates: true,
      })
    }
  }
}

/** Removes a sync record and frees the nights that only its calendar was blocking. */
export async function deleteCalendarSync(sync: {
  id: string
  propertyId: string
  roomId: string | null
  source: string
}): Promise<void> {
  const { id, propertyId, roomId, source } = sync
  await db.$transaction(async (tx) => {
    // Older "sync" clicks left duplicate rows for one calendar: the last one releases
    const sharing = await tx.iCalSync.count({ where: { propertyId, roomId, source } })
    if (sharing <= 1) await replaceSyncClaims(tx, { propertyId, roomId }, source, [])
    await tx.iCalSync.delete({ where: { id } })
  })
}

// ─── syncExternalCalendar ─────────────────────────────────────────────────────

export type { SyncResult } from '@/domains/calendar/types'

/**
 * Fetches an external iCal feed (Airbnb, Booking.com, etc.), parses it, and
 * replaces the nights this source blocks on the given property or room.
 * A feed that cannot be read throws before anything is changed.
 */
export async function syncExternalCalendar(
  propertyId: string,
  roomId: string | null,
  icalUrl: string,
  source: string,
  syncId: string,
): Promise<SyncResult> {
  // 1. Fetch the remote .ics (https + public hosts only, redirects re-validated,
  //    size capped, one total deadline) — throws SafeFetchError on policy
  //    violations and RemoteFeedError for non-2xx remote answers
  const response = await safeFetchText(icalUrl)
  if (response.status < 200 || response.status >= 300) {
    throw new RemoteFeedError(response.status)
  }

  // 2. Parse events
  const { events, unreadable } = parseICalFeed(response.body)

  // 3. Expand to one entry per blocked night (bounded per event and by horizon)
  const datesToBlock = expandEventsToDates(events)

  // 4. Replace this calendar's claims in a transaction
  const syncedDates = await db.$transaction(async (tx) => {
    await replaceSyncClaims(tx, { propertyId, roomId }, source, datesToBlock, { keep: unreadable > 0 })

    // Update sync record
    await tx.iCalSync.update({
      where: { id: syncId },
      data: { lastSyncedAt: new Date(), syncedDates: datesToBlock.length },
    })

    return datesToBlock.length
  })

  return { syncedDates, source, unreadable }
}

export function unreadableWarning(count: number): string {
  return `${count} event(s) could not be read. The other events were imported and no dates were freed.`
}

// ─── syncAllCalendars ─────────────────────────────────────────────────────────

/**
 * Syncs all active ICalSync records. Called by the cron endpoint.
 * Returns a summary of results.
 */
export async function syncAllCalendars(): Promise<{
  total: number
  succeeded: number
  failed: number
  errors: string[]
}> {
  const syncs = await db.iCalSync.findMany({
    select: {
      id: true,
      propertyId: true,
      roomId: true,
      icalUrl: true,
      source: true,
    },
  })

  let succeeded = 0
  let failed = 0
  const errors: string[] = []

  for (const sync of syncs) {
    try {
      const { unreadable } = await syncExternalCalendar(
        sync.propertyId,
        sync.roomId,
        sync.icalUrl,
        sync.source,
        sync.id,
      )
      if (unreadable > 0) throw new Error(unreadableWarning(unreadable))
      succeeded++
    } catch (err) {
      failed++
      // Feed URLs carry secret tokens: name the calendar by record id and source
      const message = `[${sync.source}] sync ${sync.id}: ${redactUrls(err)}`
      errors.push(message)
      console.error('[icalService/syncAllCalendars]', message)
    }
  }

  return { total: syncs.length, succeeded, failed, errors }
}
