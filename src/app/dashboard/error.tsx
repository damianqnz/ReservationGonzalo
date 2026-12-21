'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'

/** Error boundary of the dashboard segment: message plus a retry that re-renders it. */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const t = useTranslations('Dashboard.error')

  useEffect(() => {
    console.error('[dashboard] render error', error)
  }, [error])

  return (
    <div
      role="alert"
      className="mx-auto max-w-lg rounded-xl border border-text-main/10 bg-surface p-10 text-center"
    >
      <span className="material-symbols-outlined text-4xl text-primary" aria-hidden="true">
        error
      </span>
      <h2 className="mt-3 font-display text-2xl text-text-main">{t('title')}</h2>
      <p className="mt-2 text-sm text-text-muted">{t('description')}</p>
      {error.digest && (
        <p className="mt-2 text-xs text-text-muted">{t('reference', { digest: error.digest })}</p>
      )}
      <button
        type="button"
        onClick={reset}
        className="mt-6 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {t('retry')}
      </button>
    </div>
  )
}
