import type { Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import {
  maintenanceValueSchema,
  notificationPrefsSchema,
  type NotificationPrefs,
  type NotificationPrefsPatch,
} from '@/domains/settings/validations/settingsSchema'

export type { NotificationPrefs, NotificationPrefsPatch }

/** Prisma client or interactive-transaction client. */
export type SettingsDb = Prisma.TransactionClient

const MAINTENANCE_KEY = 'maintenance'

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = notificationPrefsSchema.parse({})

// ─── Maintenance mode ─────────────────────────────────────────────────────────

export class MaintenanceModeError extends Error {
  constructor() {
    super('The site is under maintenance. New bookings are temporarily unavailable.')
    this.name = 'MaintenanceModeError'
  }
}

/** True while maintenance mode is on. Missing or malformed data counts as off. */
export async function getMaintenanceMode(client: SettingsDb = db): Promise<boolean> {
  const row = await client.siteSetting.findUnique({ where: { key: MAINTENANCE_KEY } })
  const parsed = maintenanceValueSchema.safeParse(row?.value)
  return parsed.success ? parsed.data.enabled : false
}

export async function setMaintenanceMode(
  enabled: boolean,
  updatedById: string,
  client: SettingsDb = db,
): Promise<boolean> {
  await client.siteSetting.upsert({
    where: { key: MAINTENANCE_KEY },
    create: { key: MAINTENANCE_KEY, value: { enabled }, updatedById },
    update: { value: { enabled }, updatedById },
  })
  return enabled
}

/**
 * Guard for every public booking entry point (checkout, reservations POST).
 * @throws {MaintenanceModeError} while maintenance mode is on.
 */
export async function assertBookingsOpen(client: SettingsDb = db): Promise<void> {
  if (await getMaintenanceMode(client)) throw new MaintenanceModeError()
}

// ─── Owner profile ────────────────────────────────────────────────────────────

const PROFILE_SELECT = { name: true, email: true } as const

export async function getOwnerProfile(userId: string) {
  return db.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT })
}

export async function updateOwnerProfile(userId: string, input: { name: string }) {
  return db.user.update({
    where: { id: userId },
    data: { name: input.name.trim() },
    select: PROFILE_SELECT,
  })
}

// ─── Notification preferences ─────────────────────────────────────────────────

/** Applies defaults to a stored `User.notificationPrefs` value; malformed data falls back to defaults. */
export function parseNotificationPrefs(raw: unknown): NotificationPrefs {
  const parsed = notificationPrefsSchema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : DEFAULT_NOTIFICATION_PREFS
}

/** Per-user toggles with defaults applied. */
export async function getNotificationPrefs(
  userId: string,
  client: SettingsDb = db,
): Promise<NotificationPrefs> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { notificationPrefs: true },
  })
  return parseNotificationPrefs(user?.notificationPrefs)
}

/**
 * Merges a partial update into `User.notificationPrefs` in ONE SQL statement, so two
 * concurrent PATCHes of different toggles can never overwrite each other (no
 * read-modify-write). A missing or non-object stored value is treated as `{}`.
 * @throws {Error} when the user does not exist.
 */
export async function updateNotificationPrefs(
  userId: string,
  patch: NotificationPrefsPatch,
  client: SettingsDb = db,
): Promise<NotificationPrefs> {
  const defined = JSON.stringify(Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)))
  const rows = await client.$queryRaw<{ notificationPrefs: unknown }[]>`
    UPDATE "users"
    SET "notificationPrefs" = (
      CASE WHEN jsonb_typeof("notificationPrefs") = 'object' THEN "notificationPrefs" ELSE '{}'::jsonb END
    ) || ${defined}::jsonb
    WHERE "id" = ${userId}
    RETURNING "notificationPrefs"
  `
  if (rows.length === 0) throw new Error('User not found')
  return parseNotificationPrefs(rows[0].notificationPrefs)
}
