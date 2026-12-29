'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ResponsiveContainer, BarChart, Bar, XAxis, Tooltip, Cell } from 'recharts'

interface SparkMonth {
  month: string
  bookings: number
}

interface Props {
  data: SparkMonth[]
}

export default function SparklineSection({ data }: Props) {
  const t = useTranslations('Dashboard.home')
  const hasData = data.some((d) => d.bookings > 0)

  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="break-words font-medium text-text-main">{t('quickAnalyticsTitle')}</h3>
          <p className="break-words text-xs text-text-muted">{t('quickAnalyticsSubtitle')}</p>
        </div>
        <Link
          href="/dashboard/analytics"
          className="flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline"
        >
          {t('viewFullAnalytics')}
          <span className="material-symbols-outlined text-base">arrow_forward</span>
        </Link>
      </div>

      {hasData ? (
        <ResponsiveContainer width="100%" height={110}>
          <BarChart data={data} margin={{ top: 4, right: 4, left: -28, bottom: 0 }}>
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: 'var(--color-chart-cursor)' }}
              formatter={(v) => [v, t('sparkTooltipBookings')]}
              labelFormatter={(l) => `${l}`}
            />
            <Bar dataKey="bookings" radius={[3, 3, 0, 0]} maxBarSize={36}>
              {data.map((_, idx) => (
                <Cell
                  key={idx}
                  fill={idx === data.length - 1 ? 'var(--color-primary)' : 'var(--color-chart-primary-soft)'}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <div className="h-[110px] flex items-center justify-center">
          <p className="text-sm text-text-muted italic">{t('sparkEmpty')}</p>
        </div>
      )}
    </div>
  )
}
