'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import {
  Bell,
  CircleUserRound,
  LogOut,
  Menu,
  MessageCircle,
  Search,
} from 'lucide-react'
import NotificationPanel from '@/domains/notification/components/NotificationPanel'
import { fetchNotifications } from '@/domains/notification/lib/notificationClient'
import { reservationsSearchHref } from '@/app/dashboard/reservations/searchHref'

const POLL_INTERVAL_MS = 30_000

interface DashboardTopbarProps {
  unreadCount?: number
  collapsed?: boolean
  onOpenMenu?: (trigger: HTMLElement | null) => void
  drawerOpen?: boolean
  onUnreadChange?: (count: number) => void
}

export default function DashboardTopbar({
  unreadCount: initialCount = 0,
  collapsed = false,
  onOpenMenu,
  drawerOpen = false,
  onUnreadChange,
}: DashboardTopbarProps) {
  const { data: session } = useSession()
  const router = useRouter()
  const t = useTranslations('Layout.Dashboard.topbar')
  const tMobile = useTranslations('Layout.Dashboard.mobile')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [bellOpen, setBellOpen] = useState(false)
  const [unread, setUnread] = useState(initialCount)
  const [searchText, setSearchText] = useState('')
  const prevUnreadRef = useRef(initialCount)
  const dropdownRef = useRef<HTMLDivElement>(null)

  const userName = session?.user?.name ?? t('userFallback')
  const userEmail = session?.user?.email ?? ''
  const userImage = session?.user?.image ?? null
  const initial = userName.charAt(0).toUpperCase()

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
        onUnreadChange?.(unreadCount)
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
    const id = setInterval(() => {
      void poll()
    }, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [router, t, onUnreadChange])

  const handleUnreadChange = useCallback(
    (count: number) => {
      setUnread(count)
      prevUnreadRef.current = count
      onUnreadChange?.(count)
    },
    [onUnreadChange],
  )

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
    <header
      className={`dashboard-topbar fixed top-0 right-0 left-0 z-20 flex h-[calc(4rem+env(safe-area-inset-top,0px))] items-center justify-between gap-2 border-b border-line bg-surface/95 px-3 pt-[env(safe-area-inset-top,0px)] backdrop-blur-md sm:gap-3 sm:px-4 lg:px-8 ${
        collapsed ? 'lg:left-16' : 'lg:left-64'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={(event) => onOpenMenu?.(event.currentTarget)}
          aria-label={tMobile('openMenu')}
          aria-haspopup="dialog"
          aria-expanded={drawerOpen}
          aria-controls="dashboard-mobile-drawer"
          className="flex lg:hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-wash text-text-main transition-[background-color,color,transform] duration-150 hover:bg-wash-strong active:scale-[0.94]"
        >
          <span className="flex items-center justify-center">
            <Menu size={20} strokeWidth={1.75} />
          </span>
        </button>

        <form
          role="search"
          onSubmit={handleSearch}
          className="relative min-w-0 flex-1 max-w-md focus-within:ring-2 focus-within:ring-primary rounded-lg transition-[box-shadow]"
        >
          <Search
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            type="search"
            className="w-full min-w-0 rounded-lg border border-line bg-wash py-2 pl-9 pr-3 text-sm text-text-main placeholder:text-text-muted focus:outline-none"
            placeholder={t('searchPlaceholder')}
            aria-label={t('searchPlaceholder')}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </form>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <div className="flex items-center gap-0.5 sm:gap-1">
          {/* Bell — toggles NotificationPanel */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setDropdownOpen(false)
                setBellOpen((v) => !v)
              }}
              aria-label={t('notifications')}
              aria-expanded={bellOpen}
              className="relative flex h-11 w-11 items-center justify-center rounded-lg text-text-muted transition-[background-color,color,transform] duration-150 hover:bg-wash hover:text-text-main active:scale-[0.94]"
            >
              <span className="flex h-full items-center justify-center">
                <Bell size={20} strokeWidth={1.75} />
              </span>
              {badgeLabel && (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-surface bg-primary px-0.5">
                  <span className="text-[9px] font-medium leading-none text-background">
                    {badgeLabel}
                  </span>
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
            type="button"
            onClick={() => window.open('https://app.tawk.to/#/inbox', '_blank')}
            title={t('openInbox')}
            aria-label={t('openInbox')}
            className="hidden sm:flex h-11 w-11 items-center justify-center rounded-lg text-text-muted transition-[background-color,color,transform] duration-150 hover:bg-wash hover:text-text-main active:scale-[0.94]"
          >
            <MessageCircle size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div aria-hidden="true" className="hidden h-8 w-px bg-line sm:block" />

        {/* Profile dropdown */}
        <div ref={dropdownRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setBellOpen(false)
              setDropdownOpen((v) => !v)
            }}
            aria-label={userName}
            aria-haspopup="menu"
            aria-expanded={dropdownOpen}
            className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg text-text-main transition-[color,background-color,transform] duration-150 active:scale-[0.97] sm:justify-start"
          >
            <span className="hidden text-right sm:block">
              <span className="block text-sm font-medium leading-tight text-text-main">
                {userName}
              </span>
              <span className="block text-[10px] leading-tight text-text-muted">
                {t('roleLabel')}
              </span>
            </span>
            <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-line bg-primary">
              {userImage ? (
                <Image src={userImage} alt={userName} fill className="object-cover" />
              ) : (
                <span className="text-sm font-medium text-background">{initial}</span>
              )}
            </span>
          </button>

          {dropdownOpen && (
            <div
              role="menu"
              className="rg-menu-pop absolute right-0 z-50 mt-2 w-56 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface py-1 shadow-soft"
            >
              <div className="border-b border-line px-4 py-3">
                <p className="truncate text-sm font-medium text-text-main">{userName}</p>
                <p className="truncate text-xs font-normal text-text-muted">{userEmail}</p>
              </div>

              <Link
                href="/dashboard/settings"
                role="menuitem"
                onClick={() => setDropdownOpen(false)}
                className="flex min-h-11 items-center gap-2 px-4 text-sm font-normal text-text-main transition-colors hover:bg-wash"
              >
                <CircleUserRound size={18} strokeWidth={1.75} className="text-text-muted" />
                {t('profile')}
              </Link>

              <Link
                href="/dashboard/notifications"
                role="menuitem"
                onClick={() => setDropdownOpen(false)}
                className="flex min-h-11 items-center gap-2 px-4 text-sm font-normal text-text-main transition-colors hover:bg-wash"
              >
                <Bell size={18} strokeWidth={1.75} className="text-text-muted" />
                {t('notifications')}
                {unread > 0 && (
                  <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-medium leading-none text-background">
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>

              <div className="my-1 border-t border-line" />

              <button
                type="button"
                role="menuitem"
                onClick={handleSignOut}
                disabled={signingOut}
                className="flex min-h-11 w-full items-center gap-2 px-4 text-sm font-normal text-text-main transition-colors hover:bg-wash disabled:cursor-not-allowed disabled:opacity-50"
              >
                <LogOut size={18} strokeWidth={1.75} className="text-text-muted" />
                {signingOut ? t('signingOut') : t('signOut')}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}
