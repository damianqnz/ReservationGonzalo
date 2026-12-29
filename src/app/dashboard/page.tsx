import { redirect } from 'next/navigation'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { BookingStatus } from '@/generated/prisma/client'
import Link from 'next/link'
import SparklineSection from '@/domains/analytics/components/SparklineSection'
import { getLocale, getTranslations } from 'next-intl/server'
import { resolveLocale, type Locale } from '@/i18n/config'
import { bookingStatusBadge } from '@/domains/booking/lib/statusBadge'
import { netRevenue } from '@/domains/analytics/lib/revenue'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtDate(date: Date, locale: Locale): string {
  return new Date(date).toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function fmtCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(amount)
}

function OverviewStatCard({
  title,
  value,
  icon,
  accent = false,
}: {
  title: string
  value: string
  icon: string
  accent?: boolean
}) {
  return (
    <div className="bg-surface rounded-lg border border-line p-4 sm:p-6 shadow-sm relative overflow-hidden min-w-0">
      <div className="mb-3 flex items-start justify-between gap-2 sm:mb-4">
        <div
          className={`shrink-0 rounded-lg p-1.5 sm:p-2 ${
            accent ? 'bg-primary/10 text-primary' : 'bg-wash text-text-main'
          }`}
        >
          <span className="material-symbols-outlined block text-[20px] leading-none sm:text-[24px]">
            {icon}
          </span>
        </div>
      </div>
      <p className="break-words text-xs font-medium text-text-muted sm:text-sm">{title}</p>
      <h3 className="mt-1 break-words text-xl font-medium leading-tight tracking-tight text-text-main sm:text-2xl">
        {value}
      </h3>
      <div
        aria-hidden="true"
        className="mt-3 flex h-8 w-full items-end gap-0.5 sm:mt-4 sm:h-12 sm:gap-1"
      >
        {[40, 60, 50, 80, 70, 90].map((h, i) => (
          <div
            key={i}
            className={`flex-1 rounded-t-sm ${
              accent ? 'bg-primary/15' : 'bg-wash-strong'
            }`}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
    </div>
  )
}

function initials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function DashboardPage() {
  const session = await auth()
  if (!session?.user) redirect('/login')

  const t = await getTranslations('Dashboard.home')
  const tCommon = await getTranslations('Dashboard.common')
  const locale = resolveLocale(await getLocale())

  const isAdmin = session.user.role === 'ADMIN'
  const ownerId = session.user.id

  const ownerFilter = isAdmin ? {} : { property: { ownerId } }

  // ── Date helpers ──────────────────────────────────────────────────────────
  const now        = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const monthEnd   = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)
  const daysInMonth = monthEnd.getDate()
  const todayStart  = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayEnd    = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)
  const weekFromNow = new Date(now)
  weekFromNow.setDate(weekFromNow.getDate() + 7)

  // ── Stats (parallel) ──────────────────────────────────────────────────────
  const [activeBookings, monthRevenueAgg, checkInsToday] = await Promise.all([
    // 1. Total active — CONFIRMED + COMPLETED
    db.booking.count({
      where: {
        ...ownerFilter,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
      },
    }),
    // 2. Revenue this month — CONFIRMED + COMPLETED with checkIn in current month
    db.booking.aggregate({
      where: {
        ...ownerFilter,
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
        checkIn: { gte: monthStart, lte: monthEnd },
      },
      _sum: { totalPrice: true, discountAmount: true },
    }),
    // 3. Check-ins today — CONFIRMED with checkIn = today
    db.booking.count({
      where: {
        ...ownerFilter,
        status: BookingStatus.CONFIRMED,
        checkIn: { gte: todayStart, lte: todayEnd },
      },
    }),
  ])

  const monthRevenue = netRevenue(monthRevenueAgg._sum)

  // ── Occupancy rate for current month ──────────────────────────────────────
  const propertyWhere = isAdmin ? {} : { ownerId }
  const [properties, occupancyBookings] = await Promise.all([
    db.property.findMany({ where: propertyWhere, select: { id: true } }),
    db.booking.findMany({
      where: {
        ...ownerFilter,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        checkIn:  { lt: monthEnd },
        checkOut: { gt: monthStart },
      },
      select: { checkIn: true, checkOut: true },
    }),
  ])

  let occupiedDays = 0
  for (const b of occupancyBookings) {
    const start = b.checkIn  > monthStart ? b.checkIn  : monthStart
    const end   = b.checkOut < monthEnd   ? b.checkOut : monthEnd
    occupiedDays += Math.max(
      0,
      Math.ceil((end.getTime() - start.getTime()) / 86_400_000),
    )
  }
  const totalCapacityDays = daysInMonth * Math.max(1, properties.length)
  const occupancyRate = Math.min(100, Math.round((occupiedDays / totalCapacityDays) * 100))

  // ── Upcoming check-ins / check-outs ───────────────────────────────────────
  const bookingSelect = {
    id:               true,
    confirmationCode: true,
    guestName:        true,
    checkIn:          true,
    checkOut:         true,
    status:           true,
    totalPrice:       true,
    discountAmount:   true,
    nights:           true,
    property: { select: { title: true } },
  } as const

  const [upcomingCheckIns, upcomingCheckOuts, recentBookings] = await Promise.all([
    db.booking.findMany({
      where: {
        ...ownerFilter,
        status:  BookingStatus.CONFIRMED,
        checkIn: { gte: now, lte: weekFromNow },
      },
      select:  bookingSelect,
      orderBy: { checkIn: 'asc' },
      take:    5,
    }),
    db.booking.findMany({
      where: {
        ...ownerFilter,
        status:   BookingStatus.CONFIRMED,
        checkOut: { gte: now, lte: weekFromNow },
      },
      select:  bookingSelect,
      orderBy: { checkOut: 'asc' },
      take:    5,
    }),
    db.booking.findMany({
      where:   ownerFilter,
      select:  bookingSelect,
      orderBy: { createdAt: 'desc' },
      take:    5,
    }),
  ])

  // ── Sparkline: last 6 months booking counts ───────────────────────────────
  const monthShort = new Intl.DateTimeFormat(locale, { month: 'short' })
  const sparkMonths: { month: string; bookings: number }[] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    sparkMonths.push({ month: monthShort.format(d).replace('.', ''), bookings: 0 })
  }
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1)
  const sparkBookings = await db.booking.findMany({
    where: {
      ...ownerFilter,
      status:  { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
      checkIn: { gte: sixMonthsAgo },
    },
    select: { checkIn: true },
  })
  for (const b of sparkBookings) {
    const mIdx =
      (b.checkIn.getFullYear() - sixMonthsAgo.getFullYear()) * 12 +
      b.checkIn.getMonth() - sixMonthsAgo.getMonth()
    if (mIdx >= 0 && mIdx < 6) sparkMonths[mIdx].bookings++
  }

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5 sm:space-y-8">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="break-words font-display text-2xl text-text-main tracking-tight sm:text-3xl">
            {t('title')}
          </h2>
          <p className="mt-1 break-words text-sm text-text-muted sm:text-base">
            {t('subtitle')}
          </p>
        </div>
        <div className="flex w-full gap-3 sm:w-auto">
          <Link
            href="/dashboard/reservations"
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-background transition-opacity hover:opacity-90 sm:w-auto"
          >
            <span className="material-symbols-outlined text-lg">event_available</span>
            <span>{t('viewReservations')}</span>
          </Link>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
        <OverviewStatCard
          title={t('totalBookings')}
          value={activeBookings.toLocaleString(locale)}
          icon="event_available"
        />
        <OverviewStatCard
          title={t('monthRevenue')}
          value={fmtCurrency(monthRevenue, locale)}
          icon="payments"
          accent
        />
        <OverviewStatCard
          title={t('checkInsToday')}
          value={checkInsToday.toLocaleString(locale)}
          icon="login"
        />
        <OverviewStatCard
          title={t('occupancyRate')}
          value={`${occupancyRate}%`}
          icon="hotel"
          accent
        />
      </div>

      {/* Upcoming check-ins/outs */}
      {(upcomingCheckIns.length > 0 || upcomingCheckOuts.length > 0) && (
        <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
          {/* Check-ins */}
          <div className="min-w-0 rounded-lg border border-line bg-surface p-4 shadow-sm sm:p-6">
            <h3 className="mb-4 flex items-center gap-2 font-medium text-text-main">
              <span className="material-symbols-outlined text-xl text-emerald-400">login</span>
              {t('upcomingCheckInsTitle')}
            </h3>
            {upcomingCheckIns.length === 0 ? (
              <p className="text-sm italic text-text-muted">{t('upcomingCheckInsEmpty')}</p>
            ) : (
              <ul className="space-y-3">
                {upcomingCheckIns.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-medium text-text-main">{b.guestName}</p>
                      <p className="break-words text-xs text-text-muted">
                        {b.property?.title} · {fmtDate(b.checkIn, locale)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-400">
                      {t('nights', { count: b.nights })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Check-outs */}
          <div className="min-w-0 rounded-lg border border-line bg-surface p-4 shadow-sm sm:p-6">
            <h3 className="mb-4 flex items-center gap-2 font-medium text-text-main">
              <span className="material-symbols-outlined text-xl text-primary">logout</span>
              {t('upcomingCheckOutsTitle')}
            </h3>
            {upcomingCheckOuts.length === 0 ? (
              <p className="text-sm italic text-text-muted">{t('upcomingCheckOutsEmpty')}</p>
            ) : (
              <ul className="space-y-3">
                {upcomingCheckOuts.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-medium text-text-main">{b.guestName}</p>
                      <p className="break-words text-xs text-text-muted">
                        {b.property?.title} · {fmtDate(b.checkOut, locale)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-wash px-2 py-1 text-xs font-medium text-text-main">
                      {fmtCurrency(getFinalPrice(b), locale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Sparkline quick analytics */}
      <SparklineSection data={sparkMonths} />

      {/* Recent bookings table */}
      <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
        <div className="flex flex-col items-start justify-between gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:p-8">
          <div className="min-w-0">
            <h3 className="break-words text-lg font-medium text-text-main sm:text-xl">{t('recentTitle')}</h3>
            <p className="break-words text-sm text-text-muted">{t('recentSubtitle')}</p>
          </div>
          <Link
            href="/dashboard/reservations"
            className="shrink-0 text-sm font-medium text-primary hover:underline"
          >
            {t('viewAll')}
          </Link>
        </div>

        {recentBookings.length === 0 ? (
          <div className="p-8 text-center sm:p-12">
            <span className="material-symbols-outlined text-4xl text-text-muted">
              event_busy
            </span>
            <p className="text-text-muted mt-2">{t('recentEmptyTitle')}</p>
            <p className="text-sm text-text-muted">
              {t('recentEmptySubtitle')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-wash">
                <tr>
                  <th className="px-8 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('tableCode')}</th>
                  <th className="px-8 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('tableGuest')}</th>
                  <th className="px-8 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('tableCheckIn')}</th>
                  <th className="px-8 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('tableStatus')}</th>
                  <th className="px-8 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('tableValue')}</th>
                  <th className="px-8 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('tableAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {recentBookings.map((res) => {
                  const badge = bookingStatusBadge(res.status)
                  const s = {
                    label: badge.labelKey ? tCommon(`bookingStatus.${badge.labelKey}`) : res.status,
                    cls: badge.cls,
                  }
                  return (
                    <tr key={res.id} className="hover:bg-wash transition-colors">
                      <td className="px-8 py-4 font-bold text-text-main text-sm">
                        {res.confirmationCode}
                      </td>
                      <td className="px-8 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-wash flex items-center justify-center font-bold text-text-main text-xs">
                            {initials(res.guestName)}
                          </div>
                          <span className="text-sm font-medium">{res.guestName}</span>
                        </div>
                      </td>
                      <td className="px-8 py-4 text-sm text-text-muted">{fmtDate(res.checkIn, locale)}</td>
                      <td className="px-8 py-4">
                        <span className={`px-3 py-1 text-xs font-bold rounded-full ${s.cls}`}>
                          {s.label}
                        </span>
                      </td>
                      <td className="px-8 py-4 text-sm font-bold">{fmtCurrency(getFinalPrice(res), locale)}</td>
                      <td className="px-8 py-4">
                        <Link
                          href={`/dashboard/reservations?search=${res.confirmationCode}`}
                          aria-label={t('viewBooking')}
                          className="p-2 hover:bg-wash rounded-lg transition-all inline-block"
                        >
                          <span className="material-symbols-outlined text-text-muted">more_horiz</span>
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
