'use client'

import { usePathname } from 'next/navigation'

interface MaintenanceBannerProps {
  message: string
}

/**
 * Public-site notice shown while maintenance mode is on. The root layout decides
 * whether to render it (server-side read of the setting); it stays hidden inside the
 * dashboard so owners are never locked out of their own tools.
 */
export default function MaintenanceBanner({ message }: MaintenanceBannerProps) {
  const pathname = usePathname()
  if (pathname.startsWith('/dashboard')) return null

  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[70] bg-primary px-4 py-1.5 text-center text-xs font-medium text-background"
    >
      {message}
    </div>
  )
}
