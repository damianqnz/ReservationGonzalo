import { NotificationType, Role, type Prisma } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import type { CreateNotificationInput } from '@/domains/notification/types'
import {
  getNotificationPrefs,
  parseNotificationPrefs,
  type NotificationPrefs,
} from '@/domains/settings/services/settingsService'

/** Prisma client or an interactive-transaction client (`$transaction(async (tx) => ...)`). */
export type NotificationDb = Prisma.TransactionClient

// ─── Preference mapping ──────────────────────────────────────────────────────

const PREF_BY_TYPE: Record<NotificationType, Exclude<keyof NotificationPrefs, 'email'>> = {
  [NotificationType.NEW_BOOKING]: 'newBookings',
  [NotificationType.BOOKING_CONFIRMED]: 'newBookings',
  [NotificationType.BOOKING_CANCELLED]: 'cancellations',
  [NotificationType.PAYMENT_RECEIVED]: 'payments',
  [NotificationType.CHECK_IN_REMINDER]: 'checkInReminders',
  [NotificationType.CHECK_OUT_REMINDER]: 'checkInReminders',
  [NotificationType.NEW_REVIEW]: 'newReviews',
  [NotificationType.SYSTEM]: 'systemAlerts',
}

/** Whether the owner's toggles allow a notification of this type on a channel (email also needs the `email` toggle). */
export function prefsAllow(prefs: NotificationPrefs, type: NotificationType, channel: 'inApp' | 'push' | 'email'): boolean {
  if (!prefs[PREF_BY_TYPE[type]]) return false
  return channel === 'email' ? prefs.email : true
}

// ─── Notify all OWNER + ADMIN users ──────────────────────────────────────────

/**
 * Creates a notification for every OWNER/ADMIN user who has not turned that
 * notification type off. Useful for system-wide alerts and monthly summaries.
 *
 * @param data    - Notification payload.
 * @param ownerId - Narrows the audience to this property owner plus the admins.
 * @param mandatory - Ignores the preferences: for alerts about money.
 * @param client  - Pass the `tx` of a surrounding `$transaction` so the write joins it.
 */
export async function notifyAllOwnerAdmins(
  data: CreateNotificationInput,
  { ownerId, client = db, mandatory = false }: { ownerId?: string; client?: NotificationDb; mandatory?: boolean } = {},
) {
  try {
    const admins = await client.user.findMany({
      where: ownerId
        ? { OR: [{ id: ownerId }, { role: Role.ADMIN }] }
        : { role: { in: [Role.OWNER, Role.ADMIN] } },
      select: { id: true, notificationPrefs: true },
    })

    const recipients = admins.filter(
      (u) => mandatory || prefsAllow(parseNotificationPrefs(u.notificationPrefs), data.type, 'inApp'),
    )
    if (!recipients.length) return

    await client.notification.createMany({
      data: recipients.map((u) => ({
        userId:  u.id,
        type:    data.type,
        title:   data.title,
        message: data.message,
        data:    data.data ? (data.data as object) : undefined,
      })),
      skipDuplicates: true,
    })
  } catch (error) {
    logError('notificationService notifyAllOwnerAdmins', error)
    throw error
  }
}

export type { CreateNotificationInput }

// ─── Shared select (never exposes userId or owner PII) ───────────────────────

const NOTIFICATION_SELECT = {
  id: true,
  type: true,
  title: true,
  message: true,
  data: true,
  isRead: true,
  createdAt: true,
} as const

// ─── Service functions ───────────────────────────────────────────────────────

/** Owner of the property the notification is about, or null when it cannot be resolved. */
async function resolveOwnerId(
  data: CreateNotificationInput,
  client: NotificationDb,
): Promise<string | null> {
  if (data.propertyId) {
    const property = await client.property.findUnique({
      where: { id: data.propertyId },
      select: { ownerId: true },
    })
    return property?.ownerId ?? null
  }
  const bookingId = data.data?.bookingId
  if (typeof bookingId === 'string') return resolveBookingOwnerId(bookingId, client)
  return null
}

async function resolveBookingOwnerId(bookingId: string, client: NotificationDb): Promise<string | null> {
  const booking = await client.booking.findUnique({
    where: { id: bookingId },
    select: { property: { select: { ownerId: true } } },
  })
  return booking?.property.ownerId ?? null
}

/**
 * Creates an in-app notification for the owner of the related property
 * (`data.propertyId`, or the property of `data.data.bookingId`).
 * Honours the owner's notificationPrefs: a disabled type creates nothing.
 *
 * @param data   - Notification payload (type, title, message, optional data/propertyId).
 * @param client - Pass the `tx` of a surrounding `$transaction` so the write joins it.
 * @returns The created notification, or null when the owner opted out of this type.
 * @throws {Error} If the recipient cannot be resolved.
 */
export async function createNotification(
  data: CreateNotificationInput,
  client: NotificationDb = db,
) {
  try {
    const ownerId = await resolveOwnerId(data, client)
    if (!ownerId) {
      throw new Error('Cannot resolve notification recipient: no property owner found')
    }

    const prefs = await getNotificationPrefs(ownerId, client)
    if (!prefsAllow(prefs, data.type, 'inApp')) return null

    return await client.notification.create({
      data: {
        userId: ownerId,
        type: data.type,
        title: data.title,
        message: data.message,
        data: data.data ? (data.data as object) : undefined,
      },
      select: NOTIFICATION_SELECT,
    })
  } catch (error) {
    logError('notificationService', error)
    throw error
  }
}

/**
 * Whether the owner of a booking's property wants an email for this notification type
 * (email toggle on AND the type toggle on). Fails closed: when the owner cannot be
 * resolved, or a lookup throws, the preference is unknown, so no email is sent
 * and the problem is logged.
 */
export async function shouldEmailBookingOwner(
  bookingId: string,
  type: NotificationType,
  client: NotificationDb = db,
): Promise<boolean> {
  try {
    const ownerId = await resolveBookingOwnerId(bookingId, client)
    if (!ownerId) {
      throw new Error('Cannot resolve booking owner for email: no property owner found')
    }
    return prefsAllow(await getNotificationPrefs(ownerId, client), type, 'email')
  } catch (error) {
    logError('notificationService', error, { bookingId, type })
    return false
  }
}

/** Where the host emails about a booking go: the property's owner, else OWNER_EMAIL. */
export async function findBookingOwnerEmail(
  bookingId: string,
  client: NotificationDb = db,
): Promise<string | null> {
  try {
    const booking = await client.booking.findUnique({
      where: { id: bookingId },
      select: { property: { select: { owner: { select: { email: true } } } } },
    })
    if (booking?.property.owner.email) return booking.property.owner.email
  } catch (error) {
    logError('notificationService', error, { bookingId })
  }
  return process.env.OWNER_EMAIL || null
}

/**
 * Marks a single notification as read by its ID.
 *
 * @param id - Notification ID.
 * @returns The updated notification.
 */
export async function markAsRead(id: string) {
  try {
    return db.notification.update({
      where: { id },
      data: { isRead: true },
      select: NOTIFICATION_SELECT,
    })
  } catch (error) {
    logError('notificationService', error)
    throw error
  }
}

/**
 * Marks all unread notifications for a user as read.
 *
 * @param userId - The user's ID.
 * @returns The number of notifications updated.
 */
export async function markAllAsRead(userId: string): Promise<number> {
  try {
    const result = await db.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    })

    return result.count
  } catch (error) {
    logError('notificationService', error)
    throw error
  }
}

/**
 * Returns one page of a user's notifications (newest first) together with the
 * unread count and the overall count, in a single Prisma transaction.
 *
 * @param userId - The user's ID.
 * @param page   - `skip` rows to jump over and `take` rows to return (default: first 20).
 */
export async function listNotifications(
  userId: string,
  { skip = 0, take = 20 }: { skip?: number; take?: number } = {},
) {
  try {
    const [items, unreadCount, total] = await db.$transaction([
      db.notification.findMany({
        where: { userId },
        select: NOTIFICATION_SELECT,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      db.notification.count({ where: { userId, isRead: false } }),
      db.notification.count({ where: { userId } }),
    ])

    return { items, unreadCount, total }
  } catch (error) {
    logError('notificationService', error)
    throw error
  }
}

/**
 * Returns the count of unread notifications for a user.
 *
 * @param userId - The user's ID.
 * @returns The number of unread notifications.
 */
export async function getUnreadCount(userId: string): Promise<number> {
  try {
    return db.notification.count({
      where: { userId, isRead: false },
    })
  } catch (error) {
    logError('notificationService', error)
    throw error
  }
}
