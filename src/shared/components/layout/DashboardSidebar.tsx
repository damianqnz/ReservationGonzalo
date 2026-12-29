'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { LogOut, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import DashboardBrand from './DashboardBrand'
import {
  NAV_GROUPS,
  SETTINGS_ITEM,
  formatBadgeCount,
  getBadgeCount,
  isNavItemActive,
  type NavItem,
} from './dashboardNav'

interface Props {
  collapsed: boolean
  onToggle: () => void
  unreadCount?: number
  pendingReviewsCount?: number
}

interface NavRowProps {
  item: NavItem
  label: string
  active: boolean
  collapsed: boolean
  badgeCount: number
}

function NavRow({ item, label, active, collapsed, badgeCount }: NavRowProps) {
  const Icon = item.icon

  return (
    <Link
      href={item.href}
      title={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={`relative flex min-h-11 items-center rounded-lg text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.98] ${
        collapsed ? 'justify-center px-0' : 'gap-3 px-3'
      } ${
        active
          ? 'bg-wash text-text-main'
          : 'text-text-muted hover:bg-wash hover:text-text-main'
      }`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary"
        />
      )}

      <Icon
        size={20}
        strokeWidth={1.75}
        className={`shrink-0 ${active ? 'text-primary' : 'text-text-muted'}`}
      />
      <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 truncate'}>{label}</span>

      {badgeCount > 0 &&
        (collapsed ? (
          <>
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary ring-2 ring-surface"
            />
            <span className="sr-only">{formatBadgeCount(badgeCount)}</span>
          </>
        ) : (
          <span className="min-w-[1.25rem] rounded-full bg-primary px-1.5 py-0.5 text-center text-[10px] font-medium leading-4 text-background">
            {formatBadgeCount(badgeCount)}
          </span>
        ))}
    </Link>
  )
}

export default function DashboardSidebar({
  collapsed,
  onToggle,
  unreadCount = 0,
  pendingReviewsCount = 0,
}: Props) {
  const t = useTranslations('Layout.Dashboard.sidebar')
  const pathname = usePathname()
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    await signOut({ callbackUrl: '/login' })
  }

  return (
    <aside
      className={`fixed left-0 top-0 z-30 hidden h-dvh flex-col border-r border-line bg-surface font-body antialiased lg:flex ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        title={collapsed ? t('expand') : t('collapse')}
        aria-label={collapsed ? t('expand') : t('collapse')}
        className="absolute -right-3 top-7 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-text-muted shadow-soft transition-[color,background-color,transform] duration-150 hover:bg-wash hover:text-text-main active:scale-[0.94]"
      >
        {collapsed ? (
          <PanelLeftOpen size={14} strokeWidth={2} />
        ) : (
          <PanelLeftClose size={14} strokeWidth={2} />
        )}
      </button>

      <div className={`pt-6 pb-4 ${collapsed ? 'px-2' : 'px-4'}`}>
        <DashboardBrand subtitle={t('portal')} compact={collapsed} />
      </div>

      <nav
        aria-label={t('navigation')}
        className="hide-scrollbar flex-1 overflow-y-auto overscroll-contain px-2 py-1"
      >
        {NAV_GROUPS.map((group, index) => {
          const headingId = `sidebar-group-${group.headingKey}`
          return (
            <section
              key={group.headingKey}
              aria-labelledby={headingId}
              className={index === 0 ? '' : 'mt-2'}
            >
              {collapsed && index > 0 && (
                <div aria-hidden="true" className="mx-3 mb-2 h-px bg-line" />
              )}
              <h2
                id={headingId}
                className={
                  collapsed
                    ? 'sr-only'
                    : 'px-3 pb-1.5 pt-3 font-body text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted'
                }
              >
                {t(`groups.${group.headingKey}`)}
              </h2>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.href}>
                    <NavRow
                      item={item}
                      label={t(`nav.${item.labelKey}`)}
                      active={isNavItemActive(pathname, item.href)}
                      collapsed={collapsed}
                      badgeCount={getBadgeCount(item.badge, unreadCount, pendingReviewsCount)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </nav>

      <div
        className={`mt-auto border-t border-line px-2 py-3 ${
          collapsed ? 'space-y-1' : 'space-y-0.5'
        }`}
      >
        <ul className="space-y-0.5">
          <li>
            <NavRow
              item={SETTINGS_ITEM}
              label={t('nav.settings')}
              active={isNavItemActive(pathname, SETTINGS_ITEM.href)}
              collapsed={collapsed}
              badgeCount={0}
            />
          </li>
        </ul>

        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          title={collapsed ? (signingOut ? t('signingOut') : t('signOut')) : undefined}
          className={`flex min-h-11 w-full items-center rounded-lg text-sm font-medium text-text-muted transition-[background-color,color,transform] duration-150 hover:bg-wash hover:text-text-main active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
            collapsed ? 'justify-center px-0' : 'gap-3 px-3'
          }`}
        >
          <LogOut size={20} strokeWidth={1.75} className="shrink-0" />
          <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 truncate text-left'}>
            {signingOut ? t('signingOut') : t('signOut')}
          </span>
        </button>
      </div>
    </aside>
  )
}
