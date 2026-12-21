import { sendNotification, setVapidDetails } from 'web-push'
import { db } from '@/shared/lib/db'
import { Role, type NotificationType } from '@/generated/prisma/client'
import { logError } from '@/shared/lib/logger'
import { parseNotificationPrefs } from '@/domains/settings/services/settingsService'
import { prefsAllow } from '@/domains/notification/services/notificationService'

// ─── VAPID setup (runs once on module load) ───────────────────────────────────

const vapidPublicKey  = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY
const vapidEmail      = process.env.VAPID_EMAIL

if (vapidPublicKey && vapidPrivateKey && vapidEmail) {
  setVapidDetails(vapidEmail, vapidPublicKey, vapidPrivateKey)
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PushPayload {
  title: string
  body:  string
  url:   string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Sends a Web Push notification to a single subscription endpoint.
 *
 * @param endpoint - Subscription endpoint URL
 * @param p256dh   - P-256 DH public key
 * @param auth     - Auth secret
 * @param payload  - Notification payload
 */
export async function sendPushNotification(
  endpoint: string,
  p256dh:   string,
  auth:     string,
  payload:  PushPayload,
) {
  return sendNotification(
    { endpoint, keys: { p256dh, auth } },
    JSON.stringify(payload),
  )
}

export interface PushTarget {
  /** Notification type; the recipient's notificationPrefs toggle for it must be on. */
  type: NotificationType
  /**
   * Owner of the property the push is about. When omitted the push is a system
   * broadcast to every OWNER/ADMIN user (each still honouring their own prefs).
   */
  ownerId?: string
}

/**
 * Sends a Web Push notification to the target owner's subscriptions (or to all
 * OWNER/ADMIN users for a broadcast), skipping users whose notificationPrefs turned
 * this notification type off. Invalid/expired subscriptions are deleted automatically.
 * Always uses Promise.allSettled — never blocks the caller.
 *
 * @param payload - Notification payload
 * @param target  - Notification type (for the prefs check) and optional property owner
 */
export async function sendPushToOwner(payload: PushPayload, target: PushTarget) {
  if (!vapidPublicKey || !vapidPrivateKey || !vapidEmail) {
    logError('webPush', new Error('VAPID keys not configured — skipping push'))
    return
  }

  const allSubscriptions = await db.pushSubscription.findMany({
    where: target.ownerId
      ? { userId: target.ownerId }
      : { user: { role: { in: [Role.OWNER, Role.ADMIN] } } },
    select: {
      id: true,
      endpoint: true,
      p256dh: true,
      auth: true,
      user: { select: { notificationPrefs: true } },
    },
  })

  const subscriptions = allSubscriptions.filter((sub) =>
    prefsAllow(parseNotificationPrefs(sub.user.notificationPrefs), target.type, 'push'),
  )

  const results = await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await sendPushNotification(sub.endpoint, sub.p256dh, sub.auth, payload)
      } catch (err: unknown) {
        // Remove subscriptions that are gone (410 Gone) or invalid (404)
        const statusCode = (err as { statusCode?: number }).statusCode
        if (statusCode === 404 || statusCode === 410) {
          await db.pushSubscription
            .delete({ where: { id: sub.id } })
            .catch((cleanupError: unknown) => logError('webPush cleanup', cleanupError, { subscriptionId: sub.id }))
        }
        throw err
      }
    }),
  )

  const failed = results.filter((r) => r.status === 'rejected').length
  if (failed > 0) {
    logError('webPush', new Error(`${failed}/${subscriptions.length} push(es) failed`), { type: target.type })
  }
}
