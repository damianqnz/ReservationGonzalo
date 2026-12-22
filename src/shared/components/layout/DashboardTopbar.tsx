'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import NotificationPanel from '@/domains/notification/components/NotificationPanel'
import { fetchNotifications } from '@/domains/notification/lib/notificationClient'
import { reservationsSearchHref } from '@/app/dashboard/reservations/searchHref'

const POLL_INTERVAL_MS = 30_000

interface DashboardTopbarProps {
  unreadCount?: number
  collapsed?:   boolean
}

export default function DashboardTopbar({ unreadCount: initialCount = 0, collapsed = false }: DashboardTopbarProps) {
  const { data: session } = useSession()
  const router = useRouter()
  const t = useTranslations('Layout.Dashboard.topbar')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [signingOut,   setSigningOut]   = useState(false)
  const [bellOpen,     setBellOpen]     = useState(false)
  const [unread,       setUnread]       = useState(initialCount)
  const [searchText,   setSearchText]   = useState('')
  const prevUnreadRef = useRef(initialCount)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const bellRef     = useRef<HTMLDivElement>(null)

  const userName  = session?.user?.name  ?? t('userFallback')
  const userEmail = session?.user?.email ?? ''
  const userImage = session?.user?.image ?? null
  const initial   = userName.charAt(0).toUpperCase()

  // Click-outside for profile dropdown
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Read the unread count right away on mount, then every 30 s
  useEffect(() => {
    let cancelled = false
    let firstPoll = true
    let failing = false

    async function poll() {
      try {
        const { items, unreadCount } = await fetchNotifications(5)
        if (cancelled) return
        failing = false

        // Toast only for notifications that arrived after the page was loaded
        if (!firstPoll && unreadCount > prevUnreadRef.current) {
          const latest = items.find((n) => !n.isRead) ?? items[0]
          if (latest) {
            sileo.info({
              title: t('notificationTitle'),
              description: latest.title || t('notificationFallback'),
              button: {
                title: t('view'),
                onClick: () => router.push('/dashboard/notifications'),
              },
            })
          }
        }
        firstPoll = false

        setUnread(unreadCount)
        prevUnreadRef.current = unreadCount
      } catch (error) {
        console.error('[DashboardTopbar] unread poll failed', error)
        // One toast per outage, not one every 30 s
        if (!failing && !cancelled) {
          failing = true
          sileo.error({
            title: t('unreadErrorTitle'),
            description: t('unreadErrorDescription'),
          })
        }
      }
    }

    void poll()
    const id = setInterval(() => { void poll() }, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [router, t])

  const handleUnreadChange = useCallback((count: number) => {
    setUnread(count)
    prevUnreadRef.current = count
  }, [])

  function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    const href = reservationsSearchHref(searchText)
    if (href) router.push(href)
  }

  async function handleSignOut() {
    setSigningOut(true)
    setDropdownOpen(false)
    await signOut({ callbackUrl: '/login' })
  }

  const badgeLabel = unread > 9 ? '9+' : unread > 0 ? String(unread) : null

  return (
    <header className={`fixed top-0 right-0 h-16 border-b border-line bg-surface/80 backdrop-blur-md flex justify-between items-center px-8 z-20 transition-all duration-300 ${collapsed ? 'left-16' : 'left-64'}`}>
      <div className="flex items-center gap-4 flex-1">
        <form
          role="search"
          onSubmit={handleSearch}
          className="relative w-full max-w-md focus-within:ring-2 focus-within:ring-primary rounded-lg transition-all"
        >
          <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-xl">
            search
          </span>
          <input
            className="w-full bg-wash border-none rounded-lg pl-10 pr-4 py-2 text-sm focus:ring-0"
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </form>
      </div>

      <div className="flex items-center gap-6">
        <div className="flex items-center gap-4">
          {/* Bell — toggles NotificationPanel */}
          <div ref={bellRef} className="relative">
            <button
              onClick={() => setBellOpen((v) => !v)}
              aria-label={t('notifications')}
              className="relative p-2 hover:bg-wash rounded-full transition-all"
            >
              <span className="material-symbols-outlined text-text-muted">notifications</span>
              {badgeLabel && (
                <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 bg-primary rounded-full border-2 border-background flex items-center justify-center">
                  <span className="text-[9px] font-bold text-background px-0.5">{badgeLabel}</span>
                </span>
              )}
            </button>

            {bellOpen && (
              <NotificationPanel
                onClose={() => setBellOpen(false)}
                onUnreadChange={handleUnreadChange}
              />
            )}
          </div>

          <button
            onClick={() => window.open('https://app.tawk.to/#/inbox', '_blank')}
            title={t('openInbox')}
            aria-label={t('openInbox')}
            className="p-2 hover:bg-wash rounded-full transition-all"
          >
            <span className="material-symbols-outlined text-text-muted">chat_bubble</span>
          </button>
        </div>

        <div className="h-8 w-[1px] bg-wash-strong" />

        {/* Profile dropdown */}
        <div ref={dropdownRef} className="relative">
          <button
            onClick={() => setDropdownOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={dropdownOpen}
            className="flex items-center gap-3 cursor-pointer hover:opacity-80 transition-opacity"
          >
            <div className="text-right hidden sm:block">
              <p className="text-sm font-bold text-text-main">{userName}</p>
              <p className="text-[10px] text-text-muted">{t('roleLabel')}</p>
            </div>
            <div className="relative w-10 h-10 rounded-full overflow-hidden border-2 border-line flex items-center justify-center bg-primary">
              {userImage ? (
                <Image src={userImage} alt={userName} fill className="object-cover" />
              ) : (
                <span className="text-background text-sm font-bold">{initial}</span>
              )}
            </div>
          </button>

          {dropdownOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-56 bg-surface border border-line rounded-xl shadow-lg py-1 z-50 animate-in fade-in slide-in-from-top-1 duration-150"
            >
              <div className="px-4 py-3 border-b border-line">
                <p className="text-sm font-semibold text-text-main truncate">{userName}</p>
                <p className="text-xs text-text-muted truncate">{userEmail}</p>
              </div>

              <Link
                href="/dashboard/settings"
                role="menuitem"
                onClick={() => setDropdownOpen(false)}
                className="flex items-center gap-2 px-4 py-2.5 text-sm text-text-main hover:bg-wash transition-colors"
              >
                <span className="material-symbols-outlined text-[18px] text-text-muted">manage_accounts</span>
                {t('profile')}
              </Link>

              <Link
                href="/dashboard/notifications"
                role="menuitem"
                onClick={() => setDropdownOpen(false)}
                className="flex items-center gap-2 px-4 py-2.5 text-sm text-text-main hover:bg-wash transition-colors"
              >
                <span className="material-symbols-outlined text-[18px] text-text-muted">notifications</span>
                {t('notifications')}
                {unread > 0 && (
                  <span className="ml-auto text-[10px] font-bold bg-primary text-background px-1.5 py-0.5 rounded-full">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>

              <div className="border-t border-line my-1" />

              <button
                role="menuitem"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-primary hover:bg-wash transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-[18px]">logout</span>
                {signingOut ? t('signingOut') : t('signOut')}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
