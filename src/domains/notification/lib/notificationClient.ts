// Client-side helpers shared by the topbar, the notification panel and the notifications page.

export interface NotificationItem {
  id:        string
  type:      string
  title:     string
  message:   string
  isRead:    boolean
  createdAt: string
}

export interface NotificationsPayload {
  items:       NotificationItem[]
  unreadCount: number
}

/** Dashboard page a notification of this type deep-links to. */
export function notifUrl(type: string): string {
  switch (type) {
    case 'NEW_BOOKING':
    case 'BOOKING_CONFIRMED':
    case 'BOOKING_CANCELLED':
    case 'PAYMENT_RECEIVED':
      return '/dashboard/reservations'
    case 'NEW_REVIEW':
      return '/dashboard/reviews'
    case 'CHECK_IN_REMINDER':
    case 'CHECK_OUT_REMINDER':
      return '/dashboard/calendar'
    default:
      return '/dashboard/notifications'
  }
}

interface ApiEnvelope {
  data?: unknown
  error?: unknown
}

function apiError(json: unknown, fallback: string): string {
  const error = (json as ApiEnvelope | null)?.error
  return typeof error === 'string' && error ? error : fallback
}

/** Validates the `{ data: { items, unreadCount } }` envelope of GET /api/notifications. */
export function parseNotificationsPayload(json: unknown): NotificationsPayload {
  const data = (json as ApiEnvelope | null)?.data as Partial<NotificationsPayload> | null | undefined
  if (!data || !Array.isArray(data.items) || typeof data.unreadCount !== 'number') {
    throw new Error(apiError(json, 'Unexpected notifications response.'))
  }
  return { items: data.items, unreadCount: data.unreadCount }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json()
  } catch {
    return null
  }
}

export async function fetchNotifications(limit: number): Promise<NotificationsPayload> {
  const res = await fetch(`/api/notifications?limit=${limit}`)
  const json = await readJson(res)
  if (!res.ok) throw new Error(apiError(json, `Request failed (${res.status}).`))
  return parseNotificationsPayload(json)
}

async function patch(url: string): Promise<void> {
  const res = await fetch(url, { method: 'PATCH' })
  if (!res.ok) throw new Error(apiError(await readJson(res), `Request failed (${res.status}).`))
}

export function markNotificationRead(id: string): Promise<void> {
  return patch(`/api/notifications/${id}/read`)
}

export function markAllNotificationsRead(): Promise<void> {
  return patch('/api/notifications/read-all')
}
