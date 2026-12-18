'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signOut } from 'next-auth/react'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight } from 'lucide-react'

// ─── Nav config ───────────────────────────────────────────────────────────────

const navItems = [
  { labelKey: 'dashboard',      icon: 'dashboard',      href: '/dashboard'                    },
  { labelKey: 'reservations',   icon: 'calendar_month', href: '/dashboard/reservations'       },
  { labelKey: 'calendar',       icon: 'calendar_today', href: '/dashboard/calendar'           },
  { labelKey: 'properties',     icon: 'domain',         href: '/dashboard/properties'         },
  { labelKey: 'reviews',        icon: 'star',           href: '/dashboard/reviews'            },
  { labelKey: 'clients',        icon: 'group',          href: '/dashboard/clients'            },
  { labelKey: 'analytics',      icon: 'leaderboard',    href: '/dashboard/analytics'          },
  { labelKey: 'coupons',        icon: 'local_offer',    href: '/dashboard/coupons'            },
  { labelKey: 'notifications',  icon: 'notifications',  href: '/dashboard/notifications'      },
]

const bottomNavItems = [
  { labelKey: 'settings', icon: 'settings', href: '/dashboard/settings' },
]

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  collapsed:           boolean
  onToggle:            () => void
  unreadCount?:        number
  pendingReviewsCount?: number
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DashboardSidebar({ 
  collapsed, 
  onToggle, 
  unreadCount = 0, 
  pendingReviewsCount = 0 
}: Props) {
  const t = useTranslations('Layout.Dashboard.sidebar')
  const pathname   = usePathname()
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    await signOut({ callbackUrl: '/login' })
  }

  return (
    <aside
      className={`fixed left-0 top-0 h-screen border-r border-slate-200 bg-white flex flex-col py-6 font-sans antialiased text-sm font-medium z-30 transition-all duration-300 ${
        collapsed ? 'w-16' : 'w-64'
      }`}
    >
      {/* Toggle button — right edge of sidebar */}
      <button
        onClick={onToggle}
        className="absolute -right-3 top-8 w-6 h-6 bg-white border border-slate-200 rounded-full shadow-sm flex items-center justify-center text-slate-500 hover:text-[#1a1a2e] hover:border-slate-300 transition-colors z-10"
        title={collapsed ? t('expand') : t('collapse')}
      >
        {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
      </button>

      {/* Logo */}
      <div className={`mb-10 ${collapsed ? 'px-3' : 'px-6'}`}>
        {collapsed ? (
          <div className="w-10 h-10 bg-[#1a1a2e] flex items-center justify-center rounded-lg mx-auto">
            <span className="text-white text-xs font-extrabold tracking-tight">RG</span>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#1a1a2e] flex items-center justify-center rounded-lg shrink-0">
              <span className="material-symbols-outlined text-white">apartment</span>
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#1a1a2e] leading-tight">
                ReservationGonzalo
              </h1>
              <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
                {t('portal')}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Main nav */}
      <nav className="flex-1 space-y-1">
        {navItems.map((item) => {
          const isActive = pathname === item.href
          const name = t(`nav.${item.labelKey}`)
          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? name : undefined}
              className={`flex items-center gap-3 py-3 transition-colors duration-200 cursor-pointer active:scale-95 ${
                collapsed ? 'justify-center px-3' : 'px-6'
              } ${
                isActive
                  ? 'text-[#1a1a2e] bg-slate-100 border-r-4 border-[#1a1a2e]'
                  : 'text-slate-500 hover:text-[#1a1a2e] hover:bg-slate-50'
              }`}
            >
              <span className="material-symbols-outlined shrink-0">{item.icon}</span>
              {!collapsed && (
                <span className="flex-1 flex items-center justify-between">
                  {name}
                  {item.href === '/dashboard/notifications' && unreadCount > 0 && (
                    <span className="text-[9px] font-bold bg-[#8b1a1a] text-white px-1.5 py-0.5 rounded-full leading-none">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                  {item.href === '/dashboard/reviews' && pendingReviewsCount > 0 && (
                    <span className="text-[9px] font-bold bg-orange-600 text-white px-1.5 py-0.5 rounded-full leading-none">
                      {pendingReviewsCount > 9 ? '9+' : pendingReviewsCount}
                    </span>
                  )}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* Bottom nav */}
      <div className={`mt-auto space-y-1 ${collapsed ? 'px-2' : 'px-4'}`}>
        {bottomNavItems.map((item) => {
          const isActive = pathname === item.href
          const name = t(`nav.${item.labelKey}`)
          return (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? name : undefined}
              className={`flex items-center gap-3 py-3 transition-colors duration-200 cursor-pointer ${
                collapsed ? 'justify-center px-1' : 'px-4'
              } ${
                isActive
                  ? 'text-white bg-[#8b1a1a] rounded-lg shadow-md'
                  : 'text-slate-500 hover:text-[#1a1a2e] hover:bg-slate-50'
              }`}
            >
              <span className="material-symbols-outlined shrink-0">{item.icon}</span>
              {!collapsed && <span>{name}</span>}
            </Link>
          )
        })}

        <button
          onClick={handleSignOut}
          disabled={signingOut}
          title={collapsed ? (signingOut ? t('signingOut') : t('signOut')) : undefined}
          className={`w-full flex items-center gap-3 py-3 text-slate-500 hover:text-[#8b1a1a] hover:bg-slate-50 transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${
            collapsed ? 'justify-center px-1' : 'px-4'
          }`}
        >
          <span className="material-symbols-outlined shrink-0">logout</span>
          {!collapsed && <span>{signingOut ? t('signingOut') : t('signOut')}</span>}
        </button>
      </div>
    </aside>
  )
}
