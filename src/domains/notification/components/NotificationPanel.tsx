'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Settings, ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import NotificationPreferences from './NotificationPreferences'
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notifUrl,
  type NotificationItem,
} from '@/domains/notification/lib/notificationClient'

// ─── Types ────────────────────────────────────────────────────────────────────

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgoParts(dateStr: string): { key: string; count?: number } {
  const diff = Date.now() - new Date(dateStr).getTime()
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
    default:                   return { emoji: 'ℹ️', color: 'bg-wash' }
  }
}

// ─── Skeleton row ─────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <div className="flex gap-3 px-4 py-3 animate-pulse">
      <div className="w-9 h-9 rounded-full bg-wash shrink-0" />
      <div className="flex-1 space-y-1.5">
        <div className="h-3 bg-wash rounded w-2/3" />
        <div className="h-2.5 bg-wash rounded w-full" />
        <div className="h-2 bg-wash rounded w-1/4" />
      </div>
    </div>
  )
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  onClose:          () => void
  onUnreadChange?:  (count: number) => void
}

export default function NotificationPanel({ onClose, onUnreadChange }: Props) {
  const t = useTranslations('Dashboard.notifications')
  const router = useRouter()
  const panelRef = useRef<HTMLDivElement>(null)
  const [items,   setItems]   = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(true)
  const [prefOpen, setPrefOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fetch notifications on mount
  useEffect(() => {
    async function load() {
      try {
        const { items: loaded, unreadCount } = await fetchNotifications(20)
        setItems(loaded)
        onUnreadChange?.(unreadCount)
      } catch (err) {
        console.error('[NotificationPanel] load', err)
        setError(t('panel.loadError'))
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [onUnreadChange, t])

  // Close on click-outside
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [onClose])

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function markAllRead() {
    setError(null)
    try {
      await markAllNotificationsRead()
    } catch (err) {
      console.error('[NotificationPanel] markAllRead', err)
      setError(t('panel.markReadError'))
      return
    }
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })))
    onUnreadChange?.(0)
  }

  async function handleItemClick(item: NotificationItem) {
    if (!item.isRead) {
      setError(null)
      try {
        await markNotificationRead(item.id)
      } catch (err) {
        // Keep the item unread and stay on the panel so the failure is visible.
        console.error('[NotificationPanel] markRead', err)
        setError(t('panel.markReadError'))
        return
      }
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n)),
      )
      onUnreadChange?.(Math.max(0, items.filter((n) => !n.isRead).length - 1))
    }
    onClose()
    router.push(notifUrl(item.type))
  }

  const unread = items.filter((n) => !n.isRead).length

  function timeAgo(dateStr: string): string {
    const parts = timeAgoParts(dateStr)
    return parts.count === undefined ? t(parts.key) : t(parts.key, { count: parts.count })
  }

  return (
    <>
      <div
        ref={panelRef}
        className="rg-menu-pop fixed inset-x-3 top-[calc(4.5rem+env(safe-area-inset-top,0px))] z-50 flex max-h-[calc(100dvh-10rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] w-auto max-w-none flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xl
          sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 sm:max-w-[calc(100vw-1.5rem)] lg:max-h-[calc(100dvh-6rem)]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <h3 className="text-sm font-bold text-text-main">
            {t('panel.title')}
            {unread > 0 && (
              <span className="ml-2 text-[10px] font-bold bg-primary text-background px-1.5 py-0.5 rounded-full">
                {unread}
              </span>
            )}
          </h3>
          <div className="flex items-center gap-2">
            {unread > 0 && (
              <button
                onClick={markAllRead}
                className="text-[11px] text-text-muted hover:text-text-main transition-colors font-medium"
              >
                {t('panel.markAllRead')}
              </button>
            )}
            <button
              onClick={() => setPrefOpen(true)}
              className="p-1 text-text-muted hover:text-text-main transition-colors rounded hover:bg-wash"
              title={t('panel.preferences')}
              aria-label={t('panel.preferences')}
            >
              <Settings size={15} />
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="px-4 py-2 text-xs font-medium text-primary border-b border-line">
            {error}
          </p>
        )}

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-text-muted">
              <span className="text-4xl mb-3">🎉</span>
              <p className="text-sm font-medium">{t('panel.empty')}</p>
            </div>
          ) : (
            items.map((item) => {
              const { emoji, color } = notifIcon(item.type)
              return (
                <button
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  className={`w-full flex gap-3 px-4 py-3 text-left transition-colors hover:bg-wash ${
                    !item.isRead ? 'bg-blue-500/10' : ''
                  }`}
                >
                  {/* Unread dot */}
                  <div className="shrink-0 pt-1 w-2">
                    {!item.isRead && (
                      <div className="w-2 h-2 rounded-full bg-blue-500" />
                    )}
                  </div>
                  {/* Icon */}
                  <div className={`w-9 h-9 rounded-full ${color} flex items-center justify-center text-base shrink-0`}>
                    {emoji}
                  </div>
                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <p className={`text-[13px] leading-tight truncate ${!item.isRead ? 'font-semibold text-text-main' : 'font-medium text-text-main'}`}>
                      {item.title}
                    </p>
                    <p className="text-[12px] text-text-muted leading-snug mt-0.5 line-clamp-2">
                      {item.message}
                    </p>
                    <p className="text-[11px] text-text-muted mt-1">
                      {timeAgo(item.createdAt)}
                    </p>
                  </div>
                </button>
              )
            })
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-line px-4 py-2.5">
          <Link
            href="/dashboard/notifications"
            onClick={onClose}
            className="flex items-center justify-center gap-1.5 text-[12px] font-medium text-text-muted hover:text-text-main transition-colors"
          >
            {t('panel.viewAll')}
            <ExternalLink size={12} />
          </Link>
        </div>
      </div>

      {prefOpen && (
        <NotificationPreferences onClose={() => setPrefOpen(false)} />
      )}
    </>
  )
}
