'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Ellipsis } from 'lucide-react'
import {
  BOTTOM_BAR_ITEMS,
  formatBadgeCount,
  isNavItemActive,
} from './dashboardNav'

interface DashboardBottomBarProps {
  onOpenMore: (trigger: HTMLElement | null) => void
  drawerOpen: boolean
  unreadCount?: number
  pendingReviewsCount?: number
}

export default function DashboardBottomBar({
  onOpenMore,
  drawerOpen,
  unreadCount = 0,
  pendingReviewsCount = 0,
}: DashboardBottomBarProps) {
  const tSidebar = useTranslations('Layout.Dashboard.sidebar')
  const tMobile = useTranslations('Layout.Dashboard.mobile')
  const pathname = usePathname()

  const moreActive = !BOTTOM_BAR_ITEMS.some((item) =>
    isNavItemActive(pathname, item.href),
  )
  const pendingTotal = unreadCount + pendingReviewsCount

  return (
    <nav
      aria-label={tMobile('bottomNav')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md lg:hidden"
    >
      <ul className="grid h-16 grid-cols-5">
        {BOTTOM_BAR_ITEMS.map((item) => {
          const active = isNavItemActive(pathname, item.href)
          const Icon = item.icon
          return (
            <li key={item.href} className="min-w-0">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-full min-h-11 flex-col items-center justify-center gap-1 px-0.5 text-[9px] font-medium leading-[1.1] tracking-[-0.01em] transition-[color,background-color,transform] duration-150 active:scale-[0.97] sm:text-[10px] ${
                  active ? 'text-text-main' : 'text-text-muted'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2 rounded-b-full bg-primary"
                  />
                )}
                <Icon
                  size={20}
                  strokeWidth={1.75}
                  className={active ? 'text-primary' : 'text-text-muted'}
                />
                <span className="max-w-full text-center break-words">
                  {tSidebar(`nav.${item.labelKey}`)}
                </span>
              </Link>
            </li>
          )
        })}

        <li className="min-w-0">
          <button
            type="button"
            onClick={(event) => onOpenMore(event.currentTarget)}
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            aria-current={moreActive ? 'page' : undefined}
            className={`relative flex h-full min-h-11 w-full flex-col items-center justify-center gap-1 px-0.5 text-[9px] font-medium leading-[1.1] tracking-[-0.01em] transition-[color,background-color,transform] duration-150 active:scale-[0.97] sm:text-[10px] ${
              moreActive ? 'text-text-main' : 'text-text-muted'
            }`}
          >
            {moreActive && (
              <span
                aria-hidden="true"
                className="absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2 rounded-b-full bg-primary"
              />
            )}
            <span className="relative">
              <Ellipsis
                size={20}
                strokeWidth={1.75}
                className={moreActive ? 'text-primary' : 'text-text-muted'}
              />
              {pendingTotal > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -right-2 -top-1 min-w-[1rem] rounded-full bg-primary px-1 text-center text-[9px] font-medium leading-4 text-background"
                >
                  {formatBadgeCount(pendingTotal)}
                </span>
              )}
            </span>
            <span className="max-w-full text-center break-words">{tMobile('more')}</span>
            {pendingTotal > 0 && (
              <span className="sr-only">{tMobile('morePending', { count: pendingTotal })}</span>
            )}
          </button>
        </li>
      </ul>
    </nav>
  )
}
