'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'

interface PendingPollingProps {
  bookingId: string
}

export default function PendingPolling({ bookingId: _bookingId }: PendingPollingProps) {
  const router = useRouter()
  const t = useTranslations('Guest.polling')

  useEffect(() => {
    const interval = setInterval(() => {
      router.refresh()
    }, 3000)

    return () => clearInterval(interval)
  }, [router])

  return (
    <div className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-10 text-center shadow-xl">
      <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-blue-500/10">
        <svg
          className="h-8 w-8 animate-spin text-blue-400"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      </div>
      <h1 className="mb-3 text-xl font-bold font-display">{t('title')}</h1>
      <p className="text-text-muted">
        {t('description')}
      </p>
    </div>
  )
}
