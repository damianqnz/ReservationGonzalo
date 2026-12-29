'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts'
import type { AnalyticsData } from '@/domains/analytics/types'
import { useLocale, useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import { fetchAnalytics, fetchAnalyticsExport } from '@/domains/analytics/lib/dashboardApi'
import { errorMessage } from '@/shared/lib/feedback'

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  initialData: AnalyticsData
  properties:  { id: string; title: string }[]
  initialYear: number
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PRIMARY   = 'var(--color-primary)'
const NAVY      = 'var(--color-text-main)'
const PREV_LINE = 'var(--color-text-muted)'

const STATUS_COLORS: Record<string, string> = {
  CONFIRMED: 'var(--color-chart-green)',
  COMPLETED: 'var(--color-chart-blue)',
  CANCELLED: 'var(--color-chart-red)',
  PENDING:   'var(--color-chart-amber)',
  NO_SHOW:   'var(--color-text-muted)',
}
const STATUS_KEY: Record<string, 'confirmed' | 'completed' | 'cancelled' | 'pending' | 'noShow'> = {
  CONFIRMED: 'confirmed',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
  PENDING:   'pending',
  NO_SHOW:   'noShow',
}

const SOURCE_COLORS: Record<string, string> = {
  DIRECT:  PRIMARY,
  AIRBNB:  'var(--color-chart-airbnb)',
  BOOKING: 'var(--color-chart-sky)',
  MANUAL:  'var(--color-text-muted)',
}
const SOURCE_KEY: Record<string, 'direct' | 'website' | 'airbnb' | 'booking' | 'manual'> = {
  DIRECT:  'direct',
  WEBSITE: 'website',
  AIRBNB:  'airbnb',
  BOOKING: 'booking',
  MANUAL:  'manual',
}

const NAT_PALETTE = [
  'var(--color-primary)', 'var(--color-text-main)', 'var(--color-chart-blue)', 'var(--color-chart-green)',
  'var(--color-chart-amber)', 'var(--color-chart-violet)', 'var(--color-chart-pink)', 'var(--color-chart-teal)',
  'var(--color-chart-orange)', 'var(--color-text-muted)',
]

const ROOM_TYPE_KEY: Record<string, 'entirePlace' | 'privateRoom' | 'sharedRoom' | 'single' | 'double' | 'twin' | 'suite' | 'juniorSuite' | 'family' | 'studio'> = {
  ENTIRE_PLACE: 'entirePlace',
  PRIVATE_ROOM: 'privateRoom',
  SHARED_ROOM:  'sharedRoom',
  SINGLE:       'single',
  DOUBLE:       'double',
  TWIN:         'twin',
  SUITE:        'suite',
  JUNIOR_SUITE: 'juniorSuite',
  FAMILY:       'family',
  STUDIO:       'studio',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtEUR(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
}

function formatMonth(value: string, locale: string): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return value
  return new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2000, num - 1, 1)).replace('.', '')
}

function formatMonthLong(value: string, locale: string): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return value
  return new Intl.DateTimeFormat(locale, { month: 'long' }).format(new Date(2000, num - 1, 1))
}

function countryLabel(code: string, fallback: string, locale: string): string {
  if (code === 'XX') return fallback
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? fallback
  } catch {
    return fallback
  }
}

function fmtEURCompact(n: number): string {
  if (n >= 1000) return `€${(n / 1000).toFixed(0)}k`
  return `€${n}`
}

function flagEmoji(code: string): string {
  if (!code || code.length !== 2) return '🌍'
  return [...code.toUpperCase()].map((c) => String.fromCodePoint(c.charCodeAt(0) + 127397)).join('')
}

function pctChange(current: number, previous: number, newLabel: string): { text: string; positive: boolean } {
  if (previous === 0 && current === 0) return { text: '—', positive: true }
  if (previous === 0) return { text: newLabel, positive: true }
  const pct = ((current - previous) / previous) * 100
  return { text: `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`, positive: pct >= 0 }
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function KPICard({
  title, value, subtitle, change, vsLabel,
}: { title: string; value: string; subtitle?: string; change?: { text: string; positive: boolean }; vsLabel: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-line bg-surface p-4 shadow-sm sm:p-5">
      <p className="mb-1 break-words text-[10px] font-medium uppercase tracking-widest text-text-muted sm:text-xs">{title}</p>
      <p className="break-words text-xl font-medium leading-none text-text-main sm:text-2xl">{value}</p>
      {subtitle && <p className="mt-1 break-words text-xs text-text-muted">{subtitle}</p>}
      {change && (
        <p className={`mt-2 break-words text-xs font-medium ${change.positive ? 'text-emerald-400' : 'text-red-400'}`}>
          {change.text} {vsLabel}
        </p>
      )}
    </div>
  )
}

function SectionCard({ title, children, className = '' }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-surface rounded-xl border border-line shadow-sm min-w-0 ${className}`}>
      <div className="border-b border-line px-4 py-3 sm:px-6 sm:py-4">
        <h3 className="break-words text-base font-medium text-text-main">{title}</h3>
      </div>
      <div className="p-4 sm:p-6">{children}</div>
    </div>
  )
}

function SkeletonRow() {
  return <div className="h-[300px] bg-wash animate-pulse rounded-lg" />
}

function ChartTooltip({ active, payload, label, locale, revenueLabel }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; locale: string; revenueLabel: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-surface border border-line rounded-lg p-3 shadow-lg text-sm min-w-[140px]">
      {label && <p className="font-semibold text-text-main mb-1">{label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="text-xs py-0.5" style={{ color: p.color }}>
          {p.name}: {typeof p.value === 'number' && p.name === revenueLabel ? fmtEUR(p.value, locale) : p.value}
        </p>
      ))}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function AnalyticsClient({ initialData, properties, initialYear }: Props) {
  const t = useTranslations('Dashboard.analytics')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const [data, setData]           = useState<AnalyticsData>(initialData)
  const [year, setYear]           = useState(initialYear)
  const [propertyId, setPropertyId] = useState('')
  const [loading, setLoading]     = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const isFirst = useRef(true)

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ year: year.toString() })
      if (propertyId) params.set('propertyId', propertyId)
      setData(await fetchAnalytics(params, t('loadError')))
      setLoadError(null)
    } catch (err) {
      const message = errorMessage(err, tCommon('error'))
      setLoadError(message)
      sileo.error({ title: t('loadError'), description: message })
    } finally {
      setLoading(false)
    }
  }, [year, propertyId, t, tCommon])

  useEffect(() => {
    if (isFirst.current) { isFirst.current = false; return }
    fetchData()
  }, [fetchData])

  async function handleExport() {
    setExporting(true)
    try {
      const params = new URLSearchParams({ year: year.toString() })
      if (propertyId) params.set('propertyId', propertyId)
      const { blob, filename } = await fetchAnalyticsExport(params, t('exportError'))
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      sileo.error({ title: t('exportError'), description: errorMessage(err, tCommon('error')) })
    } finally {
      setExporting(false)
    }
  }

  const yearOptions = [initialYear - 2, initialYear - 1, initialYear]
  const totalBookings = data.yearTotals.bookings
  const totalRevenue  = data.yearTotals.revenue
  const bkChange      = pctChange(data.yearTotals.bookings, data.yearTotals.prevBookings, t('newValue'))
  const revChange     = pctChange(data.yearTotals.revenue,  data.yearTotals.prevRevenue, t('newValue'))
  const localizedBookingsByMonth = data.bookingsByMonth.map((m) => ({ ...m, month: formatMonth(m.month, locale) }))
  const localizedRevenueComparison = data.revenueComparison.map((m) => ({ ...m, month: formatMonth(m.month, locale) }))
  const localizedLtbByMonth = data.lookToBook.byMonth.map((m) => ({ ...m, month: formatMonth(m.month, locale) }))
  const hasBookings   = data.byStatus.reduce((s, x) => s + x.count, 0) > 0

  const selectors = (
    <>
        {/* Year selector */}
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="w-full min-w-0 max-w-full sm:w-auto px-3 py-2 text-sm border border-line rounded-lg bg-surface text-text-main font-medium focus:outline-none focus:ring-2 focus:ring-primary/30"
        >
          {yearOptions.map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </select>

        {/* Property filter */}
        {properties.length > 1 && (
          <select
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
            className="w-full min-w-0 max-w-full sm:w-auto px-3 py-2 text-sm border border-line rounded-lg bg-surface text-text-main font-medium focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">{t('allProperties')}</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
        )}
    </>
  )

  const errorBanner = loadError && (
    <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
      <p className="font-medium">{t('loadError')}</p>
      {loadError !== t('loadError') && <p className="mt-0.5 text-xs">{loadError}</p>}
    </div>
  )

  // ── Empty state ─────────────────────────────────────────────────────────────
  if (!hasBookings) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="min-w-0 break-words font-display text-2xl text-text-main tracking-tight sm:text-3xl">{t('title')}</h2>
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">{selectors}</div>
        </div>
        {errorBanner}
        <div className="bg-surface rounded-xl border border-line p-16 text-center">
          <span className="material-symbols-outlined text-5xl text-text-muted">bar_chart</span>
          <p className="text-text-muted mt-4 font-medium">{t('emptyTitle')}</p>
          <p className="text-sm text-text-muted mt-1">
            {t('emptySubtitle')}
          </p>
          <Link href="/dashboard/reservations" className="inline-block mt-4 text-primary text-sm font-semibold hover:underline">
            {t('viewReservations')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="break-words font-display text-2xl text-text-main tracking-tight sm:text-3xl">{t('title')}</h2>
          <p className="mt-1 break-words text-sm text-text-muted">{t('subtitle')}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          {selectors}

          {/* Export the current view (year + property) as CSV */}
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-line px-4 py-2 text-sm font-medium text-text-main hover:bg-wash disabled:opacity-50 sm:w-auto"
          >
            <span className="material-symbols-outlined text-base">download</span>
            {exporting ? t('exporting') : t('exportReport')}
          </button>
        </div>
      </div>

      {errorBanner}

      {loading && (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <span className="animate-spin material-symbols-outlined text-base">refresh</span>
          {t('updating')}
        </div>
      )}

      {/* ── ROW 1 — KPI Cards ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          title={t('kpiTotalBookings')}
          value={totalBookings.toLocaleString(locale)}
          subtitle={t('kpiYear', { year })}
          change={bkChange}
          vsLabel={t('vsPrevYear')}
        />
        <KPICard
          title={t('kpiRevenue')}
          value={fmtEUR(totalRevenue, locale)}
          subtitle={t('kpiYear', { year })}
          change={revChange}
          vsLabel={t('vsPrevYear')}
        />
        <KPICard
          title={t('kpiAvgBooking')}
          value={fmtEUR(data.avgBookingValue, locale)}
          subtitle={t('kpiAvgNights', { count: data.avgNights })}
          vsLabel={t('vsPrevYear')}
        />
        <KPICard
          title={t('kpiCancellation')}
          value={`${data.cancellationRate}%`}
          subtitle={t('kpiFromAll')}
          change={data.cancellationRate > 0 ? { text: t('kpiCancelled', { value: data.cancellationRate }), positive: data.cancellationRate < 15 } : undefined}
          vsLabel={t('vsPrevYear')}
        />
      </div>

      {/* ── ROW 2 — Main chart: Bookings + Revenue by Month ──────────────────── */}
      <SectionCard title={t('bookingsAndRevenue', { year })}>
        {loading ? <SkeletonRow /> : (
          <ResponsiveContainer width="100%" height={320}>
            <ComposedChart data={localizedBookingsByMonth} margin={{ top: 8, right: 24, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-chart-grid)" />
              <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }} />
              <YAxis yAxisId="left" tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }} allowDecimals={false} />
              <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }} tickFormatter={fmtEURCompact} />
              <Tooltip content={<ChartTooltip locale={locale} revenueLabel={t('legendRevenue')} />} />
              <Legend formatter={(v) => v === 'bookings' ? t('legendBookings') : t('legendRevenue')} />
              <Bar yAxisId="left" dataKey="bookings" name={t('legendBookings')} fill={PRIMARY} radius={[4, 4, 0, 0]} maxBarSize={40} />
              <Line yAxisId="right" type="monotone" dataKey="revenue" name={t('legendRevenue')} stroke={NAVY} strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </SectionCard>

      {/* ── ROW 3 — Revenue comparison + Status pie ───────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard title={t('revenueComparison', { year, prev: year - 1 })}>
          {loading ? <SkeletonRow /> : (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={localizedRevenueComparison} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-chart-grid)" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }} />
                <YAxis tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }} tickFormatter={fmtEURCompact} />
                <Tooltip
                  formatter={(value, name) => [
                    fmtEUR(typeof value === 'number' ? value : 0, locale),
                    name === 'currentYear' ? `${year}` : `${year - 1}`,
                  ]}
                  labelFormatter={(l) => String(t('monthLabel', { month: String(l) }))}
                />
                <Legend formatter={(v) => v === 'currentYear' ? `${year}` : `${year - 1}`} />
                <Line type="monotone" dataKey="currentYear"  stroke={PRIMARY}   strokeWidth={2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="previousYear" stroke={PREV_LINE} strokeWidth={2} dot={{ r: 3 }} strokeDasharray="4 2" />
              </LineChart>
            </ResponsiveContainer>
          )}
        </SectionCard>

        <SectionCard title={t('statusTitle')}>
          {loading ? <SkeletonRow /> : (
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={data.byStatus}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="45%"
                  outerRadius={90}
                  label={({ percent }) =>
                    (percent ?? 0) > 0.04 ? `${((percent ?? 0) * 100).toFixed(0)}%` : ''
                  }
                  labelLine={false}
                >
                  {data.byStatus.map((entry) => (
                    <Cell key={entry.status} fill={STATUS_COLORS[entry.status] ?? 'var(--color-text-muted)'} />
                  ))}
                </Pie>
                <Tooltip formatter={(value, name) => [value, STATUS_KEY[name as string] ? tCommon(`bookingStatus.${STATUS_KEY[name as string]}`) : name]} />
                <Legend
                  formatter={(v) => STATUS_KEY[v] ? tCommon(`bookingStatus.${STATUS_KEY[v]}`) : v}
                  iconType="circle"
                  iconSize={10}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </SectionCard>
      </div>

      {/* ── ROW 4 — Nationality + Source ─────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SectionCard title={t('nationalityTitle')}>
          {loading ? <SkeletonRow /> : data.byNationality.length === 0 ? (
            <p className="text-sm text-text-muted italic">{t('noNationality')}</p>
          ) : (() => {
            const natTotal = data.byNationality.reduce((s, n) => s + n.bookings, 0)
            const nationality = data.byNationality.map((n) => ({
              ...n,
              countryName: countryLabel(n.country, n.country === 'XX' ? t('unspecified') : n.countryName, locale),
            }))
            return (
              <div className="flex flex-col gap-4">
                {/* PieChart */}
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={nationality}
                      dataKey="bookings"
                      nameKey="countryName"
                      cx="50%"
                      cy="45%"
                      outerRadius={90}
                      label={({ percent }) =>
                        (percent ?? 0) > 0.04 ? `${((percent ?? 0) * 100).toFixed(0)}%` : ''
                      }
                      labelLine={false}
                    >
                      {nationality.map((_, idx) => (
                        <Cell key={idx} fill={NAT_PALETTE[idx % NAT_PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value, name) => {
                        const entry = nationality.find((n) => n.countryName === name)
                        const flag = entry && entry.country !== 'XX' ? flagEmoji(entry.country) : '🌍'
                        return [value, `${flag} ${name}`]
                      }}
                    />
                    <Legend
                      formatter={(v) => {
                        const entry = nationality.find((n) => n.countryName === v)
                        const flag = entry && entry.country !== 'XX' ? flagEmoji(entry.country) : '🌍'
                        return `${flag} ${v}`
                      }}
                      iconType="circle"
                      iconSize={10}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Summary table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRank')}</th>
                        <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colCountry')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colBookings')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colPctTotal')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nationality.map((row, idx) => {
                        const isUnknown = row.country === 'XX'
                        const displayFlag = isUnknown ? '🌍' : flagEmoji(row.country)
                        const displayName = row.countryName
                        const pct = natTotal > 0 ? ((row.bookings / natTotal) * 100).toFixed(1) : '0.0'
                        return (
                          <tr key={row.country} className="border-b border-line hover:bg-wash transition-colors">
                            <td className="py-2 px-3 font-bold text-text-muted">#{idx + 1}</td>
                            <td className="py-2 px-3 font-semibold text-text-main">
                              <span className="mr-1">{displayFlag}</span>{displayName}
                            </td>
                            <td className="py-2 px-3 text-right">{row.bookings}</td>
                            <td className="py-2 px-3 text-right text-text-muted">{pct}%</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          })()}
        </SectionCard>

        <SectionCard title={t('sourceTitle')}>
          {loading ? <SkeletonRow /> : data.bySource.length === 0 ? (
            <p className="text-sm text-text-muted italic">{t('noSource')}</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={data.bySource}
                  dataKey="count"
                  nameKey="source"
                  cx="50%"
                  cy="45%"
                  outerRadius={90}
                  label={({ name, percent }) =>
                    (percent ?? 0) > 0.04 ? `${SOURCE_KEY[name as string] ? t(`source.${SOURCE_KEY[name as string]}`) : name} ${((percent ?? 0) * 100).toFixed(0)}%` : ''
                  }
                  labelLine={false}
                >
                  {data.bySource.map((entry) => (
                    <Cell key={entry.source} fill={SOURCE_COLORS[entry.source] ?? 'var(--color-text-muted)'} />
                  ))}
                </Pie>
                <Tooltip formatter={(value, name) => [value, SOURCE_KEY[name as string] ? t(`source.${SOURCE_KEY[name as string]}`) : name]} />
                <Legend formatter={(v) => SOURCE_KEY[v] ? t(`source.${SOURCE_KEY[v]}`) : v} iconType="circle" iconSize={10} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </SectionCard>
      </div>

      {/* ── ROW 5 — Top months table ──────────────────────────────────────────── */}
      <SectionCard title={t('topMonthsTitle')}>
        {data.topMonths.length === 0 ? (
          <p className="text-sm text-text-muted italic">{t('noData')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRank')}</th>
                  <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colMonth')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colTotalBookings')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colAvgRevenue')}</th>
                </tr>
              </thead>
              <tbody>
                {data.topMonths.map((row, idx) => (
                  <tr key={row.month} className="border-b border-line hover:bg-wash transition-colors">
                    <td className="py-3 px-3 font-bold text-text-muted">
                      {idx === 0 ? '🏆' : `#${idx + 1}`}
                    </td>
                    <td className="py-3 px-3 font-semibold text-text-main">
                      {formatMonthLong(row.month, locale)}
                      {idx === 0 && (
                        <span className="ml-2 text-[10px] font-bold text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full">
                          {t('bestMonth')}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold">{row.bookings}</td>
                    <td className="py-3 px-3 text-right text-primary font-bold">{fmtEUR(row.avgRevenue, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* ── ROW 6 — Property performance (only if multiple) ──────────────────── */}
      {data.byProperty.length > 1 && (
        <SectionCard title={t('propertyPerfTitle')}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colProperty')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colBookings')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRevenueTotal')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colOccupancy')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colAvgPerBooking')}</th>
                </tr>
              </thead>
              <tbody>
                {data.byProperty.map((row) => (
                  <tr key={row.propertyId} className="border-b border-line hover:bg-wash transition-colors">
                    <td className="py-3 px-3 font-semibold text-text-main">{row.propertyTitle}</td>
                    <td className="py-3 px-3 text-right">{row.bookings}</td>
                    <td className="py-3 px-3 text-right font-bold text-primary">{fmtEUR(row.revenue, locale)}</td>
                    <td className="py-3 px-3 text-right">
                      <span className={`font-semibold ${row.occupancyRate >= 70 ? 'text-emerald-400' : row.occupancyRate >= 40 ? 'text-amber-400' : 'text-text-muted'}`}>
                        {row.occupancyRate}%
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right text-text-main">
                      {row.bookings > 0 ? fmtEUR(Math.round(row.revenue / row.bookings), locale) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* ── Room type breakdown ───────────────────────────────────────────────── */}
      {data.byRoomType.length > 0 && (
        <SectionCard title={t('roomTypeTitle')}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colType')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colBookings')}</th>
                  <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRevenueTotal')}</th>
                </tr>
              </thead>
              <tbody>
                {data.byRoomType.map((row) => (
                  <tr key={row.type} className="border-b border-line hover:bg-wash transition-colors">
                    <td className="py-3 px-3 font-semibold text-text-main">
                      {ROOM_TYPE_KEY[row.type] ? t(`roomType.${ROOM_TYPE_KEY[row.type]}`) : row.type}
                    </td>
                    <td className="py-3 px-3 text-right">{row.bookings}</td>
                    <td className="py-3 px-3 text-right font-bold text-primary">{fmtEUR(row.revenue, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* ════════════════════════════════════════════════════════════════════════
          MÉTRICAS AVANÇADAS
          ════════════════════════════════════════════════════════════════════ */}
      <div className="pt-4">
        <h3 className="text-xl font-extrabold text-text-main mb-1">{t('advancedTitle')}</h3>
        <p className="text-sm text-text-muted mb-6">{t('advancedSubtitle')}</p>

        {/* ── A: Eficiência do Inventário ─────────────────────────────────────── */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-5 bg-primary rounded-full" />
            <h4 className="text-base font-bold text-text-main">{t('invEfficiencyTitle')}</h4>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Card A1: Casa Completa vs Quartos */}
            <SectionCard title={t('invCompareTitle')}>
              {loading ? <SkeletonRow /> : (() => {
                const inv = data.inventoryComparison
                const chartData = [
                  { label: t('invEntirePlace'),       shortLabel: t('invShortEntire'),   revenue: inv.entirePlace.revenue,     bookings: inv.entirePlace.bookings,     avgValue: inv.entirePlace.avgValue     },
                  { label: t('invIndividualRooms'), shortLabel: t('invShortRooms'),    revenue: inv.individualRooms.revenue,  bookings: inv.individualRooms.bookings, avgValue: inv.individualRooms.avgValue },
                  { label: t('invDirectProperty'),  shortLabel: t('invShortProperty'), revenue: inv.directProperty.revenue,  bookings: inv.directProperty.bookings,  avgValue: inv.directProperty.avgValue  },
                ]
                const hasData = chartData.some((d) => d.bookings > 0)
                return hasData ? (
                  <div className="flex flex-col gap-4">
                    <ResponsiveContainer width="100%" height={220}>
                      <ComposedChart data={chartData} margin={{ top: 12, right: 24, left: 8, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-chart-grid)" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                        <YAxis yAxisId="left"  tickFormatter={fmtEURCompact} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                        <YAxis yAxisId="right" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
                        <Tooltip
                          formatter={(value, name) =>
                            name === 'revenue'
                              ? [fmtEUR(typeof value === 'number' ? value : 0, locale), t('legendRevenue')]
                              : [value, t('legendBookings')]
                          }
                        />
                        <Legend formatter={(v) => v === 'revenue' ? t('legendRevenue') : t('legendBookings')} />
                        <Bar yAxisId="left"  dataKey="revenue"  name="revenue"  fill={PRIMARY} radius={[4, 4, 0, 0]} maxBarSize={40} />
                        <Bar yAxisId="right" dataKey="bookings" name="bookings" fill={NAVY}    radius={[4, 4, 0, 0]} maxBarSize={40} opacity={0.75} />
                      </ComposedChart>
                    </ResponsiveContainer>
                    {/* avgValue row */}
                    <div className="grid grid-cols-3 gap-2">
                      {chartData.map((d) => (
                        <div key={d.label} className="text-center bg-wash rounded-lg p-2">
                          <p className="text-[10px] text-text-muted font-semibold uppercase tracking-wide">{d.shortLabel}</p>
                          <p className="text-sm font-bold text-primary">{d.avgValue > 0 ? fmtEUR(d.avgValue, locale) : '—'}</p>
                          <p className="text-[10px] text-text-muted">{t('invAvgValue')}</p>
                        </div>
                      ))}
                    </div>
                    <p className={`text-xs font-semibold px-3 py-2 rounded-lg ${inv.entirePlace.avgValue >= inv.individualRooms.avgValue * 0.8 ? 'bg-blue-500/10 text-blue-400' : 'bg-emerald-500/10 text-emerald-400'}`}>
                      💡 {t(`insights.${inv.recommendation}`)}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-text-muted italic">{t('invNoData')}</p>
                )
              })()}
            </SectionCard>

            {/* Card A2: Dias Bloqueados por Casa Completa */}
            <SectionCard title={t('blockedTitle')}>
              {loading ? <SkeletonRow /> : data.blockedOpportunities.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 text-center">
                  <span className="material-symbols-outlined text-3xl text-text-muted mb-2">check_circle</span>
                  <p className="text-sm text-text-muted">{t('blockedNone')}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-xs text-text-muted italic">
                    {t('blockedDesc')}
                  </p>
                  {data.blockedOpportunities.map((opp) => (
                    <div key={opp.propertyId} className="bg-wash rounded-xl p-4">
                      <p className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-2">{opp.propertyTitle}</p>
                      <div className="flex items-end justify-between">
                        <div>
                          <p className="text-3xl font-extrabold text-text-main">{opp.blockedDays}</p>
                          <p className="text-xs text-text-muted">{t('blockedDays')}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-bold text-primary">{fmtEUR(opp.estimatedLostRevenue, locale)}</p>
                          <p className="text-xs text-text-muted">{t('estimatedLost')}</p>
                        </div>
                      </div>
                      <div className="mt-3 h-2 bg-wash-strong rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full"
                          style={{ width: `${Math.min(100, (opp.blockedDays / 365) * 100)}%` }}
                        />
                      </div>
                      <p className="text-[10px] text-text-muted mt-1">{t('yearPercent', { value: ((opp.blockedDays / 365) * 100).toFixed(1) })}</p>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>

        {/* ── B: Tempo e Antecipação ──────────────────────────────────────────── */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-5 bg-surface rounded-full" />
            <h4 className="text-base font-bold text-text-main">{t('timeTitle')}</h4>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Card B1: Lead Time */}
            <SectionCard title={t('leadTimeTitle')}>
              {loading ? <SkeletonRow /> : (() => {
                const lt = data.leadTimeAnalysis
                const rows = [
                  { label: t('labelOverall'),          avg: lt.overall.avg,         median: lt.overall.median,         color: 'var(--color-text-muted)' },
                  { label: t('labelEntirePlace'),      avg: lt.entirePlace.avg,     median: lt.entirePlace.median,     color: PRIMARY   },
                  { label: t('labelIndividualRooms'),  avg: lt.individualRooms.avg, median: lt.individualRooms.median, color: NAVY      },
                ]
                return (
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-3">
                      {rows.map((row) => (
                        <div key={row.label} className="flex items-center justify-between bg-wash rounded-xl px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: row.color }} />
                            <span className="text-sm font-semibold text-text-main">{row.label}</span>
                          </div>
                          <div className="flex items-center gap-4 text-right">
                            <div>
                              <p className="text-lg font-extrabold text-text-main">{row.avg}</p>
                              <p className="text-[10px] text-text-muted">{t('daysAvg')}</p>
                            </div>
                            <div>
                              <p className="text-lg font-bold text-text-muted">{row.median}</p>
                              <p className="text-[10px] text-text-muted">{t('daysMedian')}</p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs font-semibold bg-wash text-text-main px-3 py-2 rounded-lg">
                      📅 {t(`insights.${lt.insight}`)}
                    </p>
                  </div>
                )
              })()}
            </SectionCard>

            {/* Card B2: ALOS */}
            <SectionCard title={t('alosTitle')}>
              {loading ? <SkeletonRow /> : (() => {
                const al = data.alosAnalysis
                const insightText = t(`insights.${al.insight}`)
                const isWarning = insightText.startsWith('⚠️')
                const rows = [
                  { label: t('labelOverall'),          value: al.overall,         color: 'var(--color-text-muted)' },
                  { label: t('labelEntirePlace'),      value: al.entirePlace,     color: PRIMARY   },
                  { label: t('labelIndividualRooms'),  value: al.individualRooms, color: NAVY      },
                ]
                return (
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-3 gap-3">
                      {rows.map((row) => (
                        <div key={row.label} className="text-center bg-wash rounded-xl p-4">
                          <div className="w-2 h-2 rounded-full mx-auto mb-2" style={{ backgroundColor: row.color }} />
                          <p className="text-2xl font-extrabold" style={{ color: row.color }}>
                            {row.value > 0 ? row.value : '—'}
                          </p>
                          <p className="text-[10px] text-text-muted mt-0.5">{row.value > 0 ? t('nightsUnit') : t('noDataShort')}</p>
                          <p className="text-[10px] font-semibold text-text-muted mt-1">{row.label}</p>
                        </div>
                      ))}
                    </div>
                    <p className={`text-xs font-semibold px-3 py-2 rounded-lg ${isWarning ? 'bg-red-500/10 text-red-400' : 'bg-emerald-500/10 text-emerald-400'}`}>
                      {insightText}
                    </p>
                  </div>
                )
              })()}
            </SectionCard>
          </div>
        </div>

        {/* ── C: Saúde Financeira ─────────────────────────────────────────────── */}
        <div className="mb-4">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-1 h-5 bg-emerald-600 rounded-full" />
            <h4 className="text-base font-bold text-text-main">{t('financeTitle')}</h4>
          </div>

          <div className="space-y-6">
            {/* RevPAR */}
            <SectionCard title={t('revparTitle')}>
              {loading ? <SkeletonRow /> : data.revparByProperty.length === 0 ? (
                <p className="text-sm text-text-muted italic">{t('revparNoData')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="text-left  py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colProperty')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRevpar')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colOccupancyRate')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">ADR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.revparByProperty.map((row) => {
                        const revparColor = row.revpar >= 50 ? 'text-emerald-400' : row.revpar >= 20 ? 'text-amber-400' : 'text-red-400'
                        return (
                          <tr key={row.propertyId} className="border-b border-line hover:bg-wash transition-colors">
                            <td className="py-3 px-3 font-semibold text-text-main">{row.propertyTitle}</td>
                            <td className={`py-3 px-3 text-right font-extrabold text-base ${revparColor}`}>
                              {fmtEUR(row.revpar, locale)}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <span className={`font-semibold ${row.occupancyRate >= 70 ? 'text-emerald-400' : row.occupancyRate >= 40 ? 'text-amber-400' : 'text-text-muted'}`}>
                                {row.occupancyRate}%
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right text-text-main font-medium">
                              {row.adr > 0 ? fmtEUR(row.adr, locale) : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            {/* Net ADR by channel */}
            <SectionCard title={t('channelRevenueTitle')}>
              {loading ? <SkeletonRow /> : data.netAdrByChannel.length === 0 ? (
                <p className="text-sm text-text-muted italic">{t('noSource')}</p>
              ) : (() => {
                const totGross = data.netAdrByChannel.reduce((s, r) => s + r.grossRevenue,  0)
                const totFees  = data.netAdrByChannel.reduce((s, r) => s + r.estimatedFees, 0)
                const totNet   = data.netAdrByChannel.reduce((s, r) => s + r.netRevenue,    0)
                const totBk    = data.netAdrByChannel.reduce((s, r) => s + r.bookings,      0)
                const CHANNEL_COLORS: Record<string, string> = {
                  DIRECT: 'bg-emerald-500/10 text-emerald-400', AIRBNB: 'bg-orange-500/10 text-orange-400',
                  BOOKING: 'bg-blue-500/10 text-blue-400',      MANUAL: 'bg-wash text-text-main',
                }
                return (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="text-left  py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colChannel')}</th>
                          <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colBookings')}</th>
                          <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colGrossRevenue')}</th>
                          <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colEstimatedFees')}</th>
                          <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colNetRevenue')}</th>
                          <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colNetAdr')}</th>
                          <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colFeeRate')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.netAdrByChannel.map((row) => (
                          <tr key={row.source} className="border-b border-line hover:bg-wash transition-colors">
                            <td className="py-3 px-3">
                              <span className={`text-xs font-bold px-2 py-1 rounded-full ${CHANNEL_COLORS[row.source] ?? 'bg-wash text-text-main'}`}>
                                {SOURCE_KEY[row.source] ? t(`source.${SOURCE_KEY[row.source]}`) : row.source}
                              </span>
                            </td>
                            <td className="py-3 px-3 text-right">{row.bookings}</td>
                            <td className="py-3 px-3 text-right text-text-muted">{fmtEUR(row.grossRevenue, locale)}</td>
                            <td className="py-3 px-3 text-right text-red-400 font-medium">
                              {row.estimatedFees > 0 ? `−${fmtEUR(row.estimatedFees, locale)}` : '—'}
                            </td>
                            <td className="py-3 px-3 text-right font-bold text-primary">{fmtEUR(row.netRevenue, locale)}</td>
                            <td className="py-3 px-3 text-right text-text-main">{row.netAdr > 0 ? fmtEUR(row.netAdr, locale) : '—'}</td>
                            <td className="py-3 px-3 text-right text-text-muted text-xs">{row.feeRate}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-line bg-wash font-bold">
                          <td className="py-3 px-3 text-xs font-bold text-text-muted uppercase">{t('colTotal')}</td>
                          <td className="py-3 px-3 text-right">{totBk}</td>
                          <td className="py-3 px-3 text-right text-text-muted">{fmtEUR(totGross, locale)}</td>
                          <td className="py-3 px-3 text-right text-red-400">{totFees > 0 ? `−${fmtEUR(totFees, locale)}` : '—'}</td>
                          <td className="py-3 px-3 text-right text-primary">{fmtEUR(totNet, locale)}</td>
                          <td colSpan={2} />
                        </tr>
                      </tfoot>
                    </table>
                    <p className="text-[11px] text-text-muted mt-3 px-1">{t('feesNote')}</p>
                  </div>
                )
              })()}
            </SectionCard>

            {/* Cancellation by channel */}
            <SectionCard title={t('cancelChannelTitle')}>
              {loading ? <SkeletonRow /> : data.cancellationByChannel.length === 0 ? (
                <p className="text-sm text-text-muted italic">{t('noSource')}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="text-left  py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colChannel')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colTotalReservations')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colCancelled')}</th>
                        <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRate')}</th>
                        <th className="text-left  py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colAssessment')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.cancellationByChannel.map((row) => {
                        const rate = row.cancellationRate
                        const rateCls = rate < 5 ? 'bg-emerald-500/10 text-emerald-400' : rate <= 15 ? 'bg-amber-500/10 text-amber-400' : 'bg-red-500/10 text-red-400'
                        return (
                          <tr key={row.source} className="border-b border-line hover:bg-wash transition-colors">
                            <td className="py-3 px-3 font-semibold text-text-main">
                              {SOURCE_KEY[row.source] ? t(`source.${SOURCE_KEY[row.source]}`) : row.source}
                            </td>
                            <td className="py-3 px-3 text-right">{row.totalBookings}</td>
                            <td className="py-3 px-3 text-right text-red-400">{row.cancelled}</td>
                            <td className="py-3 px-3 text-right">
                              <span className={`text-xs font-bold px-2 py-1 rounded-full ${rateCls}`}>
                                {rate.toFixed(1)}%
                              </span>
                            </td>
                            <td className="py-3 px-3 text-xs text-text-muted">{t(`insights.${row.recommendation}`)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </div>
        </div>

        {/* ── D — LOOK-TO-BOOK ──────────────────────────────────────────────── */}
        <div>
          <h3 className="text-lg font-bold text-text-main mb-4 flex items-center gap-2">
            <span className="material-symbols-outlined text-primary">manage_search</span>
            {t('ltbTitle')}
          </h3>
          <div className="grid grid-cols-1 gap-6">
            <SectionCard title={t('ltbConversionTitle')}>
              {data.lookToBook.totalSearches === 0 ? (
                <div className="h-32 flex flex-col items-center justify-center gap-2">
                  <span className="material-symbols-outlined text-3xl text-text-muted">manage_search</span>
                  <p className="text-sm text-text-muted italic">{t('ltbNoData')}</p>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* KPI row */}
                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-wash rounded-lg p-4 text-center">
                      <p className="text-2xl font-extrabold text-text-main">{data.lookToBook.totalSearches}</p>
                      <p className="text-xs text-text-muted mt-1">{t('ltbTotalSearches')}</p>
                    </div>
                    <div className="bg-wash rounded-lg p-4 text-center">
                      <p className="text-2xl font-extrabold text-emerald-400">{data.lookToBook.totalConversions}</p>
                      <p className="text-xs text-text-muted mt-1">{t('ltbConverted')}</p>
                    </div>
                    <div className={`rounded-lg p-4 text-center ${data.lookToBook.conversionRate >= 20 ? 'bg-emerald-500/10' : data.lookToBook.conversionRate >= 10 ? 'bg-amber-500/10' : 'bg-red-500/10'}`}>
                      <p className={`text-2xl font-extrabold ${data.lookToBook.conversionRate >= 20 ? 'text-emerald-400' : data.lookToBook.conversionRate >= 10 ? 'text-amber-400' : 'text-red-400'}`}>
                        {data.lookToBook.conversionRate.toFixed(1)}%
                      </p>
                      <p className="text-xs text-text-muted mt-1">{t('ltbConversionRate')}</p>
                    </div>
                  </div>
                  {/* Insight */}
                  <p className="text-sm text-text-main italic">{t(`insights.${data.lookToBook.insight}`)}</p>
                  {/* Monthly trend */}
                  <div>
                    <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">{t('ltbMonthlyTrend', { year })}</p>
                    <ResponsiveContainer width="100%" height={200}>
                      <LineChart data={localizedLtbByMonth} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-chart-grid)" />
                        <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} axisLine={false} tickLine={false} />
                        <Tooltip formatter={(v, name) => [typeof v === 'number' ? (name === 'rate' ? `${v.toFixed(1)}%` : v) : v, name === 'searches' ? t('ltbSearches') : name === 'conversions' ? t('ltbConversions') : t('ltbRatePct')]} />
                        <Legend formatter={(v) => v === 'searches' ? t('ltbSearches') : v === 'conversions' ? t('ltbConversions') : t('ltbRatePct')} />
                        <Line type="monotone" dataKey="searches" stroke="var(--color-chart-primary-soft)" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="conversions" stroke="var(--color-primary)" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  {/* By property */}
                  {data.lookToBook.byProperty.length > 0 && (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-3">{t('ltbByProperty')}</p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-line">
                              <th className="text-left py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colProperty')}</th>
                              <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colSearches')}</th>
                              <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colConversions')}</th>
                              <th className="text-right py-2 px-3 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('colRate')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.lookToBook.byProperty.map((row) => {
                              const rateCls = row.rate >= 20 ? 'bg-emerald-500/10 text-emerald-400' : row.rate >= 10 ? 'bg-amber-500/10 text-amber-400' : 'bg-red-500/10 text-red-400'
                              return (
                                <tr key={row.propertyId} className="border-b border-line hover:bg-wash transition-colors">
                                  <td className="py-3 px-3 font-semibold text-text-main">{row.title === 'ltbUnknownProperty' ? t('ltbUnknownProperty') : row.title}</td>
                                  <td className="py-3 px-3 text-right">{row.searches}</td>
                                  <td className="py-3 px-3 text-right text-emerald-400">{row.conversions}</td>
                                  <td className="py-3 px-3 text-right">
                                    <span className={`text-xs font-bold px-2 py-1 rounded-full ${rateCls}`}>
                                      {row.rate.toFixed(1)}%
                                    </span>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      </div>
    </div>
  )
}
