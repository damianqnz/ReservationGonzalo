import { NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'

/**
 * Shared authorisation helpers for API routes.
 *
 * - `requireSession` / `requireRole` resolve the caller (401 / 403).
 * - `assert*Access` check that a resource belongs to the caller through its
 *   property (ADMIN: every resource). A resource that does not exist and one that
 *   belongs to someone else produce the same 404, so existence is never leaked.
 *
 * Every guard returns `{ ok: true, ... }` or `{ ok: false, response }`; routes
 * return `response` as is.
 */

export interface AuthUser {
  id: string
  role: string
  email?: string | null
}

export type Guard<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; response: NextResponse }

function deny(status: number, error: string): { ok: false; response: NextResponse } {
  return { ok: false, response: NextResponse.json({ data: null, error }, { status }) }
}

const notFound = (what: string) => deny(404, `${what} not found.`)

export function isAdmin(user: AuthUser): boolean {
  return user.role === 'ADMIN'
}

/** Prisma `where` fragment restricting a Property to the caller (ADMIN: no restriction). */
function propertyScope(user: AuthUser): { ownerId?: string } {
  return isAdmin(user) ? {} : { ownerId: user.id }
}

// ─── Session / role ──────────────────────────────────────────────────────────

export async function requireSession(): Promise<Guard<{ user: AuthUser }>> {
  const session = await auth()
  if (!session?.user) return deny(401, 'Unauthorized.')
  return { ok: true, user: session.user }
}

/** ADMIN is allowed wherever OWNER is. */
export async function requireRole(...roles: string[]): Promise<Guard<{ user: AuthUser }>> {
  const guard = await requireSession()
  if (!guard.ok) return guard
  const allowed = roles.includes('OWNER') ? [...roles, 'ADMIN'] : roles
  if (!allowed.includes(guard.user.role)) return deny(403, 'Forbidden.')
  return guard
}

// ─── Ownership ───────────────────────────────────────────────────────────────

export async function assertPropertyAccess(
  user: AuthUser,
  propertyId: string,
): Promise<Guard<{ property: { id: string; ownerId: string; slug: string } }>> {
  const property = await db.property.findFirst({
    where: { id: propertyId, ...propertyScope(user) },
    select: { id: true, ownerId: true, slug: true },
  })
  return property ? { ok: true, property } : notFound('Property')
}

export async function assertRoomAccess(
  user: AuthUser,
  roomId: string,
): Promise<Guard<{ room: { id: string; propertyId: string } }>> {
  const room = await db.room.findFirst({
    where: { id: roomId, property: propertyScope(user) },
    select: { id: true, propertyId: true },
  })
  return room ? { ok: true, room } : notFound('Room')
}

export async function assertBookingAccess(
  user: AuthUser,
  bookingId: string,
): Promise<Guard<{ booking: { id: string; propertyId: string } }>> {
  const booking = await db.booking.findFirst({
    where: { id: bookingId, property: propertyScope(user) },
    select: { id: true, propertyId: true },
  })
  return booking ? { ok: true, booking } : notFound('Reservation')
}

/** `kind` selects the table: whole-property blocks or per-room blocks. */
export async function assertBlockedDateAccess(
  user: AuthUser,
  id: string,
  kind: 'property' | 'room',
): Promise<Guard> {
  const block =
    kind === 'room'
      ? await db.roomBlockedDate.findFirst({
          where: { id, room: { property: propertyScope(user) } },
          select: { id: true },
        })
      : await db.blockedDate.findFirst({
          where: { id, property: propertyScope(user) },
          select: { id: true },
        })
  return block ? { ok: true } : notFound('Block')
}

// ─── Cloudinary folders / publicIds ──────────────────────────────────────────

/** `properties/<slug>` or `properties/<slug>/rooms/<roomId>`; nothing else is a valid upload folder. */
const FOLDER_RE = /^properties\/([a-z0-9-]+)(?:\/rooms\/([A-Za-z0-9_-]+))?$/

/** Resolves a folder to an owned property (and room, if named) or denies. */
async function folderAccess(user: AuthUser, folder: string): Promise<Guard | null> {
  const match = FOLDER_RE.exec(folder)
  if (!match) return null
  const [, slug, roomId] = match
  const property = await db.property.findFirst({
    where: { slug, ...propertyScope(user) },
    select: { id: true },
  })
  if (!property) return notFound('Property')
  if (roomId) {
    const room = await db.room.findFirst({
      where: { id: roomId, propertyId: property.id },
      select: { id: true },
    })
    if (!room) return notFound('Room')
  }
  return { ok: true }
}

/** Upload folder must be an allowlisted `properties/...` path under a property the caller owns. */
export async function assertUploadFolderAccess(user: AuthUser, folder: string): Promise<Guard> {
  return (await folderAccess(user, folder)) ?? deny(400, 'Invalid folder.')
}

/**
 * A publicId may be deleted when it is a registered property/room image of the caller, or,
 * for an upload not yet registered (cleanup after a failed save), when its folder is one the
 * caller may upload to. Anything else is a 404.
 */
export async function assertImagePublicIdAccess(user: AuthUser, publicId: string): Promise<Guard> {
  const [propertyImage, roomImage] = await Promise.all([
    db.propertyImage.findFirst({ where: { publicId }, select: { id: true } }),
    db.roomImage.findFirst({ where: { publicId }, select: { id: true } }),
  ])

  if (propertyImage || roomImage) {
    const [ownedProperty, ownedRoom] = await Promise.all([
      db.propertyImage.findFirst({
        where: { publicId, property: propertyScope(user) },
        select: { id: true },
      }),
      db.roomImage.findFirst({
        where: { publicId, room: { property: propertyScope(user) } },
        select: { id: true },
      }),
    ])
    return ownedProperty || ownedRoom ? { ok: true } : notFound('Image')
  }

  const folder = publicId.slice(0, publicId.lastIndexOf('/'))
  const access = await folderAccess(user, folder)
  return access?.ok ? access : notFound('Image')
}

// ─── Property filter for list endpoints ──────────────────────────────────────

/**
 * Builds the `propertyId` filter for list/export queries. A requested property the
 * caller does not own (or an owner without properties) yields `null`: return an empty result.
 */
export async function resolvePropertyFilter(
  user: AuthUser,
  requestedPropertyId?: string,
): Promise<{ propertyId?: string | { in: string[] } } | null> {
  if (isAdmin(user)) return requestedPropertyId ? { propertyId: requestedPropertyId } : {}

  const owned = await db.property.findMany({
    where: { ownerId: user.id },
    select: { id: true },
  })
  const ids = owned.map((p) => p.id)

  if (requestedPropertyId) {
    return ids.includes(requestedPropertyId) ? { propertyId: requestedPropertyId } : null
  }
  return ids.length > 0 ? { propertyId: { in: ids } } : null
}
