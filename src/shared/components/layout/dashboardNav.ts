import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  CalendarDays,
  LayoutDashboard,
  ReceiptText,
  Settings,
  Star,
  Ticket,
  Users,
} from 'lucide-react'

export type NavLabelKey =
  | 'dashboard'
  | 'reservations'
  | 'calendar'
  | 'properties'
  | 'clients'
  | 'reviews'
  | 'coupons'
  | 'invoicing'
  | 'analytics'
  | 'notifications'
  | 'settings'

export type NavGroupKey = 'operations' | 'management' | 'insights'

export type NavBadge = 'notifications' | 'reviews'

export interface NavItem {
  labelKey: NavLabelKey
  icon: LucideIcon
  href: string
  badge?: NavBadge
}

export interface NavGroup {
  headingKey: NavGroupKey
  items: readonly NavItem[]
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    headingKey: 'operations',
    items: [
      { labelKey: 'dashboard', icon: LayoutDashboard, href: '/dashboard' },
      { labelKey: 'reservations', icon: CalendarCheck, href: '/dashboard/reservations' },
      { labelKey: 'calendar', icon: CalendarDays, href: '/dashboard/calendar' },
    ],
  },
  {
    headingKey: 'management',
    items: [
      { labelKey: 'properties', icon: Building2, href: '/dashboard/properties' },
      { labelKey: 'clients', icon: Users, href: '/dashboard/clients' },
      { labelKey: 'reviews', icon: Star, href: '/dashboard/reviews', badge: 'reviews' },
      { labelKey: 'coupons', icon: Ticket, href: '/dashboard/coupons' },
      { labelKey: 'invoicing', icon: ReceiptText, href: '/dashboard/facturacion' },
    ],
  },
  {
    headingKey: 'insights',
    items: [
      { labelKey: 'analytics', icon: BarChart3, href: '/dashboard/analytics' },
      { labelKey: 'notifications', icon: Bell, href: '/dashboard/notifications', badge: 'notifications' },
    ],
  },
]

export const SETTINGS_ITEM: NavItem = {
  labelKey: 'settings',
  icon: Settings,
  href: '/dashboard/settings',
}

export const ALL_NAV_ITEMS: readonly NavItem[] = [
  ...NAV_GROUPS.flatMap((group) => [...group.items]),
  SETTINGS_ITEM,
]

const BOTTOM_BAR_HREFS: readonly string[] = [
  '/dashboard',
  '/dashboard/reservations',
  '/dashboard/calendar',
  '/dashboard/properties',
]

export const BOTTOM_BAR_ITEMS: readonly NavItem[] = ALL_NAV_ITEMS.filter((item) =>
  BOTTOM_BAR_HREFS.includes(item.href),
)

/** `/dashboard` is the index only; every other destination owns its nested routes. */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard'
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function getBadgeCount(
  badge: NavBadge | undefined,
  unreadCount = 0,
  pendingReviewsCount = 0,
): number {
  if (badge === 'notifications') return unreadCount
  if (badge === 'reviews') return pendingReviewsCount
  return 0
}

export function formatBadgeCount(count: number): string {
  return count > 9 ? '9+' : String(count)
}
