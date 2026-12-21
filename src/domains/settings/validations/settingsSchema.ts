import { z } from 'zod'

// ─── Maintenance mode ─────────────────────────────────────────────────────────

export const maintenanceBodySchema = z.object({
  enabled: z.boolean(),
})

/** Shape stored in SiteSetting(key = "maintenance").value */
export const maintenanceValueSchema = z.object({
  enabled: z.boolean(),
})

// ─── Owner profile ────────────────────────────────────────────────────────────

export const profileBodySchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(100, 'Name is too long.'),
})

// ─── Notification preferences ─────────────────────────────────────────────────

const PREF_KEYS = [
  'email',
  'newBookings',
  'payments',
  'cancellations',
  'checkInReminders',
  'newReviews',
  'systemAlerts',
] as const

/** Stored shape; every toggle defaults to on so a missing key never silences a user. */
export const notificationPrefsSchema = z.object({
  email: z.boolean().default(true),
  newBookings: z.boolean().default(true),
  payments: z.boolean().default(true),
  cancellations: z.boolean().default(true),
  checkInReminders: z.boolean().default(true),
  newReviews: z.boolean().default(true),
  systemAlerts: z.boolean().default(true),
})

/** PATCH body: any subset of the toggles, at least one, no unknown keys. */
export const notificationPrefsPatchSchema = z
  .strictObject(Object.fromEntries(PREF_KEYS.map((k) => [k, z.boolean().optional()])) as Record<
    (typeof PREF_KEYS)[number],
    z.ZodOptional<z.ZodBoolean>
  >)
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'At least one preference is required.',
  })

export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>
export type NotificationPrefsPatch = z.infer<typeof notificationPrefsPatchSchema>
