'use client'

import { useSyncExternalStore } from 'react'
import DashboardSidebar from './DashboardSidebar'
import DashboardTopbar from './DashboardTopbar'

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
  children:             React.ReactNode
  unreadCount?:         number
  pendingReviewsCount?: number
  userName?:            string
}

export default function DashboardLayout({ 
  children, 
  unreadCount = 0, 
  pendingReviewsCount = 0,
  userName 
}: DashboardLayoutProps) {
  const collapsed = useSyncExternalStore(
    subscribeCollapsed,
    getCollapsedSnapshot,
    getCollapsedServerSnapshot,
  )

  function toggleSidebar() {
    const next = !collapsed
    localStorage.setItem(COLLAPSED_KEY, String(next))
    for (const listener of collapsedListeners) listener()
  }

  return (
    <div className="min-h-screen bg-background">
      <DashboardSidebar 
        collapsed={collapsed} 
        onToggle={toggleSidebar} 
        unreadCount={unreadCount} 
        pendingReviewsCount={pendingReviewsCount}
      />

      <div
        className={`flex flex-col min-h-screen transition-all duration-300 ${
          collapsed ? 'pl-16' : 'pl-64'
        }`}
      >
        <DashboardTopbar unreadCount={unreadCount} collapsed={collapsed} />
        <main className="flex-1 mt-16 p-8">
          {children}
        </main>
      </div>
    </div>
  )
}
