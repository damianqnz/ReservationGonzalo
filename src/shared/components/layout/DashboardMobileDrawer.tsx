'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import { LogOut, X } from 'lucide-react'
import DashboardBrand from './DashboardBrand'
import {
  NAV_GROUPS,
  SETTINGS_ITEM,
  formatBadgeCount,
  getBadgeCount,
  isNavItemActive,
  type NavItem,
} from './dashboardNav'

interface DashboardMobileDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  unreadCount?: number
  pendingReviewsCount?: number
  returnFocusRef?: RefObject<HTMLElement | null>
}

interface DrawerRowProps {
  item: NavItem
  label: string
  active: boolean
  badgeCount: number
  onNavigate: () => void
}

function DrawerRow({ item, label, active, badgeCount, onNavigate }: DrawerRowProps) {
  const Icon = item.icon

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={`relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98] ${
        active
          ? 'bg-wash text-text-main'
          : 'text-text-muted hover:bg-wash hover:text-text-main'
      }`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary"
        />
      )}
      <Icon
        size={20}
        strokeWidth={1.75}
        className={`shrink-0 ${active ? 'text-primary' : 'text-text-muted'}`}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badgeCount > 0 && (
        <span className="min-w-[1.25rem] rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-medium leading-4 text-background">
          {formatBadgeCount(badgeCount)}
        </span>
      )}
    </Link>
  )
}

export default function DashboardMobileDrawer({
  open,
  onOpenChange,
  unreadCount = 0,
  pendingReviewsCount = 0,
  returnFocusRef,
}: DashboardMobileDrawerProps) {
  const tSidebar = useTranslations('Layout.Dashboard.sidebar')
  const tMobile = useTranslations('Layout.Dashboard.mobile')
  const pathname = usePathname()
  const [signingOut, setSigningOut] = useState(false)
  const lastPathnameRef = useRef(pathname)

  useEffect(() => {
    if (lastPathnameRef.current === pathname) return
    lastPathnameRef.current = pathname
    onOpenChange(false)
  }, [pathname, onOpenChange])

  async function handleSignOut() {
    setSigningOut(true)
    onOpenChange(false)
    await signOut({ callbackUrl: '/login' })
  }

  const close = () => onOpenChange(false)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Overlay className="rg-drawer-overlay fixed inset-0 z-40 bg-background/75 backdrop-blur-sm" />

      <Dialog.Content
        id="dashboard-mobile-drawer"
        aria-modal="true"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef?.current?.focus()
        }}
        className="rg-drawer-panel fixed left-0 top-0 z-50 flex h-dvh w-[min(20rem,85vw)] max-w-[85vw] flex-col border-r border-line bg-surface font-body text-sm font-medium text-text-main shadow-soft"
      >
        <Dialog.Title className="sr-only">{tMobile('menuTitle')}</Dialog.Title>
        <Dialog.Description className="sr-only">
          {tMobile('menuDescription')}
        </Dialog.Description>

        <div className="flex items-start justify-between gap-3 px-4 pb-3 pt-[calc(1.25rem+env(safe-area-inset-top,0px))]">
          <DashboardBrand subtitle={tSidebar('portal')} />
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label={tMobile('closeMenu')}
              className="-mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted transition-[color,background-color,transform] duration-150 hover:bg-wash hover:text-text-main active:scale-[0.94]"
            >
              <X size={20} strokeWidth={1.75} />
            </button>
          </Dialog.Close>
        </div>

        <nav
          aria-label={tSidebar('navigation')}
          className="hide-scrollbar flex-1 overflow-y-auto overscroll-contain px-3 pb-4"
        >
          {NAV_GROUPS.map((group, index) => {
            const headingId = `drawer-group-${group.headingKey}`
            return (
              <section
                key={group.headingKey}
                aria-labelledby={headingId}
                className={index === 0 ? '' : 'mt-3'}
              >
                <h2
                  id={headingId}
                  className="px-3 pb-1.5 pt-2 font-body text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted"
                >
                  {tSidebar(`groups.${group.headingKey}`)}
                </h2>
                <ul className="space-y-0.5">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <DrawerRow
                        item={item}
                        label={tSidebar(`nav.${item.labelKey}`)}
                        active={isNavItemActive(pathname, item.href)}
                        badgeCount={getBadgeCount(item.badge, unreadCount, pendingReviewsCount)}
                        onNavigate={close}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </nav>

        <div className="space-y-0.5 border-t border-line px-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3">
          <DrawerRow
            item={SETTINGS_ITEM}
            label={tSidebar('nav.settings')}
            active={isNavItemActive(pathname, SETTINGS_ITEM.href)}
            badgeCount={0}
            onNavigate={close}
          />

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-text-muted transition-[background-color,color,transform] duration-150 hover:bg-wash hover:text-text-main active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LogOut size={20} strokeWidth={1.75} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">
              {signingOut ? tSidebar('signingOut') : tSidebar('signOut')}
            </span>
          </button>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}
