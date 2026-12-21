import { getTranslations } from 'next-intl/server'

/** Shown while a dashboard page streams in. */
export default async function DashboardLoading() {
  const t = await getTranslations('Dashboard.common')

  return (
    <div role="status" aria-live="polite" className="space-y-8 animate-pulse">
      <span className="sr-only">{t('loading')}</span>
      <div className="space-y-3">
        <div className="h-8 w-64 rounded-lg bg-surface" />
        <div className="h-4 w-96 max-w-full rounded-lg bg-surface" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl border border-text-main/10 bg-surface" />
        ))}
      </div>
      <div className="h-80 rounded-xl border border-text-main/10 bg-surface" />
    </div>
  )
}
