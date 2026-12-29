'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import DashboardSidebar from './DashboardSidebar'
import DashboardTopbar from './DashboardTopbar'
import DashboardBottomBar from './DashboardBottomBar'
import DashboardMobileDrawer from './DashboardMobileDrawer'

const COLLAPSED_KEY = 'rg-sidebar-collapsed'
const collapsedListeners = new Set<() => void>()

function subscribeCollapsed(listener: () => void) {
  collapsedListeners.add(listener)
  return () => {
    collapsedListeners.delete(listener)
  }
}

function getCollapsedSnapshot() {
  return localStorage.getItem(COLLAPSED_KEY) === 'true'
}

function getCollapsedServerSnapshot() {
  return false
}

interface DashboardLayoutProps {
  children: React.ReactNode
  unreadCount?: number
  pendingReviewsCount?: number
  userName?: string
}

export default function DashboardLayout({
  children,
  unreadCount = 0,
  pendingReviewsCount = 0,
}: DashboardLayoutProps) {
  const collapsed = useSyncExternalStore(
    subscribeCollapsed,
    getCollapsedSnapshot,
    getCollapsedServerSnapshot,
  )
  const [unread, setUnread] = useState(unreadCount)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  function toggleSidebar() {
    const next = !collapsed
    localStorage.setItem(COLLAPSED_KEY, String(next))
    for (const listener of collapsedListeners) listener()
  }

  function openDrawer(trigger: HTMLElement | null) {
    returnFocusRef.current = trigger
    setDrawerOpen(true)
  }

  return (
    <div className="dashboard-shell min-h-dvh bg-background">
      <DashboardSidebar
        collapsed={collapsed}
        onToggle={toggleSidebar}
        unreadCount={unread}
        pendingReviewsCount={pendingReviewsCount}
      />

      <div
        className={`flex min-h-dvh min-w-0 flex-col ${
          collapsed ? 'lg:pl-16' : 'lg:pl-64'
        }`}
      >
        <DashboardTopbar
          unreadCount={unread}
          collapsed={collapsed}
          onOpenMenu={openDrawer}
          drawerOpen={drawerOpen}
          onUnreadChange={setUnread}
        />

        <main className="mt-[calc(4rem+env(safe-area-inset-top,0px))] min-w-0 flex-1 px-4 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8 lg:pt-8">
          {children}
        </main>

        <DashboardBottomBar
          onOpenMore={openDrawer}
          drawerOpen={drawerOpen}
          unreadCount={unread}
          pendingReviewsCount={pendingReviewsCount}
        />

        <DashboardMobileDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          unreadCount={unread}
          pendingReviewsCount={pendingReviewsCount}
          returnFocusRef={returnFocusRef}
        />
      </div>
    </div>
  )
}
