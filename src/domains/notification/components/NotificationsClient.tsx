'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { assertOk, errorMessage } from '@/shared/lib/feedback'
import {
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from '@/domains/notification/lib/notificationClient'

// ─── Types ────────────────────────────────────────────────────────────────────

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgoParts(dateStr: string): { key: string; count?: number } {
  const diff  = Date.now() - new Date(dateStr).getTime()
  const mins  = Math.floor(diff / 60_000)
  const hours = Math.floor(diff / 3_600_000)
  const days  = Math.floor(diff / 86_400_000)

  if (mins < 1)   return { key: 'time.now' }
  if (mins < 60)  return { key: 'time.minutes', count: mins }
  if (hours < 24) return { key: 'time.hours', count: hours }
  if (days === 1) return { key: 'time.yesterday' }
  return { key: 'time.days', count: days }
}

function notifIcon(type: string): { emoji: string; color: string } {
  switch (type) {
    case 'NEW_BOOKING':        return { emoji: '📅', color: 'bg-emerald-500/10' }
    case 'BOOKING_CONFIRMED':  return { emoji: '✅', color: 'bg-emerald-500/10' }
    case 'PAYMENT_RECEIVED':   return { emoji: '💰', color: 'bg-emerald-500/10' }
    case 'BOOKING_CANCELLED':  return { emoji: '❌', color: 'bg-red-500/10' }
    case 'CHECK_IN_REMINDER':  return { emoji: '🏠', color: 'bg-blue-500/10' }
    case 'CHECK_OUT_REMINDER': return { emoji: '🚪', color: 'bg-blue-500/10' }
    case 'NEW_REVIEW':         return { emoji: '⭐', color: 'bg-yellow-500/10' }
    default:                   return { emoji: 'ℹ️', color: 'bg-white/5' }
  }
}

type FilterTab = 'all' | 'bookings' | 'payments' | 'reviews' | 'system'

const TABS: { key: FilterTab; labelKey: string }[] = [
  { key: 'all',      labelKey: 'list.tabAll' },
  { key: 'bookings', labelKey: 'list.tabBookings' },
  { key: 'payments', labelKey: 'list.tabPayments' },
  { key: 'reviews',  labelKey: 'list.tabReviews' },
  { key: 'system',   labelKey: 'list.tabSystem' },
]

function matchesFilter(type: string, tab: FilterTab): boolean {
  if (tab === 'all') return true
  if (tab === 'bookings')  return ['NEW_BOOKING', 'BOOKING_CONFIRMED', 'BOOKING_CANCELLED', 'CHECK_IN_REMINDER', 'CHECK_OUT_REMINDER'].includes(type)
  if (tab === 'payments')  return type === 'PAYMENT_RECEIVED'
  if (tab === 'reviews')   return type === 'NEW_REVIEW'
  if (tab === 'system')    return type === 'SYSTEM'
  return true
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  initialItems:   NotificationItem[]
  initialUnread:  number
  initialHasMore: boolean
  pageSize:       number
}

export default function NotificationsClient({ initialItems, initialUnread, initialHasMore, pageSize }: Props) {
  const t = useTranslations('Dashboard.notifications')
  const locale = useLocale()
  const router = useRouter()
  const [items,     setItems]     = useState(initialItems)
  const [unread,    setUnread]    = useState(initialUnread)
  const [tab,       setTab]       = useState<FilterTab>('all')
  const [markingAll, setMarkingAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pageNo,      setPageNo]      = useState(1)
  const [hasMore,     setHasMore]     = useState(initialHasMore)
  const [loadingMore, setLoadingMore] = useState(false)

  const filtered = items.filter((n) => matchesFilter(n.type, tab))

  function timeAgo(dateStr: string): string {
    const parts = timeAgoParts(dateStr)
    return parts.count === undefined ? t(parts.key) : t(parts.key, { count: parts.count })
  }

  async function handleLoadMore() {
    setLoadingMore(true)
    setError(null)
    try {
      const nextPage = pageNo + 1
      const res = await fetch(`/api/notifications?page=${nextPage}&pageSize=${pageSize}`)
      const json = (await assertOk(res, t('list.loadMoreError'))) as {
        data?: { items?: NotificationItem[]; unreadCount?: number; hasMore?: boolean }
      } | null
      const data = json?.data
      if (!data || !Array.isArray(data.items)) throw new Error(t('list.loadMoreError'))
      const fresh = data.items
      // Skip rows already shown (new notifications shift the pages)
      setItems((prev) => {
        const seen = new Set(prev.map((n) => n.id))
        return [...prev, ...fresh.filter((n) => !seen.has(n.id))]
      })
      setPageNo(nextPage)
      setHasMore(data.hasMore === true)
    } catch (err) {
      console.error('[NotificationsClient] loadMore', err)
      setError(errorMessage(err, t('list.loadMoreError')))
    } finally {
      setLoadingMore(false)
    }
  }

  async function handleMarkAll() {
    setMarkingAll(true)
    setError(null)
    try {
      await markAllNotificationsRead()
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })))
      setUnread(0)
      router.refresh()
    } catch (err) {
      console.error('[NotificationsClient] markAll', err)
      setError(t('list.markReadError'))
    } finally {
      setMarkingAll(false)
    }
  }

  async function handleItemClick(item: NotificationItem) {
    if (item.isRead) return
    setError(null)
    try {
      await markNotificationRead(item.id)
    } catch (err) {
      // No optimistic update: the item stays unread when the server refused.
      console.error('[NotificationsClient] markRead', err)
      setError(t('list.markReadError'))
      return
    }
    setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)))
    setUnread((c) => Math.max(0, c - 1))
  }

  return (
    <div>
      {/* Toolbar */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        {/* Filter tabs */}
        <div className="flex gap-1 bg-white/5 rounded-lg p-1">
          {TABS.map((tabItem) => (
            <button
              key={tabItem.key}
              onClick={() => setTab(tabItem.key)}
              className={`px-3 py-1.5 text-[13px] font-medium rounded-md transition-all ${
                tab === tabItem.key
                  ? 'bg-surface shadow-sm text-text-main'
                  : 'text-text-muted hover:text-text-main'
              }`}
            >
              {t(tabItem.labelKey)}
            </button>
          ))}
        </div>

        {/* Mark all read */}
        {unread > 0 && (
          <button
            onClick={handleMarkAll}
            disabled={markingAll}
            className="text-sm font-medium text-primary hover:underline disabled:opacity-50"
          >
            {markingAll ? t('list.markingAll') : t('list.markAllRead')}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="mb-3 text-sm font-medium text-primary">{error}</p>
      )}

      {/* List */}
      <div className="bg-surface rounded-xl border border-white/10 divide-y divide-white/10 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-text-muted">
            <span className="text-5xl mb-4">🎉</span>
            <p className="text-sm font-medium">{t('list.empty')}</p>
          </div>
        ) : (
          filtered.map((item) => {
            const { emoji, color } = notifIcon(item.type)
            const date = new Date(item.createdAt)
            return (
              <div
                key={item.id}
                onClick={() => handleItemClick(item)}
                className={`flex gap-4 px-5 py-4 transition-colors cursor-pointer hover:bg-white/5 ${
                  !item.isRead ? 'bg-blue-500/10' : ''
                }`}
              >
                {/* Unread dot */}
                <div className="shrink-0 pt-2 w-2">
                  {!item.isRead && (
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                  )}
                </div>
                {/* Icon */}
                <div className={`w-10 h-10 rounded-full ${color} flex items-center justify-center text-lg shrink-0`}>
                  {emoji}
                </div>
                {/* Content */}
                <div className="flex-1 min-w-0">
                  <p className={`text-[14px] leading-snug ${!item.isRead ? 'font-semibold text-text-main' : 'font-medium text-text-main'}`}>
                    {item.title}
                  </p>
                  <p className="text-[13px] text-text-muted mt-0.5 leading-relaxed">
                    {item.message}
                  </p>
                </div>
                {/* Timestamp */}
                <div className="shrink-0 text-right">
                  <p className="text-[11px] text-text-muted">{timeAgo(item.createdAt)}</p>
                  <p className="text-[11px] text-text-muted mt-0.5">
                    {date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  </p>
                </div>
              </div>
            )
          })
        )}
      </div>

      {hasMore && (
        <div className="mt-4 flex justify-center">
          <button
            onClick={handleLoadMore}
            disabled={loadingMore}
            className="px-4 py-2 text-sm font-medium border border-white/10 rounded-lg hover:bg-white/5 disabled:opacity-50"
          >
            {loadingMore ? t('list.loadingMore') : t('list.loadMore')}
          </button>
        </div>
      )}
    </div>
  )
}
