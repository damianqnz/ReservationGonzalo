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
    <div className="bg-surface rounded-lg shadow-sm border border-white/10 p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-bold text-text-main">{t('quickAnalyticsTitle')}</h3>
          <p className="text-xs text-text-muted">{t('quickAnalyticsSubtitle')}</p>
        </div>
        <Link
          href="/dashboard/analytics"
          className="text-primary text-sm font-semibold hover:underline flex items-center gap-1"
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
              cursor={{ fill: 'color-mix(in oklab, #f3eadb 8%, transparent)' }}
              formatter={(v) => [v, t('sparkTooltipBookings')]}
              labelFormatter={(l) => `${l}`}
            />
            <Bar dataKey="bookings" radius={[3, 3, 0, 0]} maxBarSize={36}>
              {data.map((_, idx) => (
                <Cell
                  key={idx}
                  fill={idx === data.length - 1 ? 'var(--color-primary)' : 'color-mix(in oklab, #d0703a 35%, #131209)'}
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
