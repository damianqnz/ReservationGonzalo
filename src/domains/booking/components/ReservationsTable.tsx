'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import CheckInModal from '@/domains/booking/components/CheckInModal'
import BookingDetailModal from '@/domains/booking/components/BookingDetailModal'
import { AccessBadge } from '@/domains/booking/components/AccessDelivery'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import { useLocale, useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import { errorMessage } from '@/shared/lib/feedback'
import { patchReservation } from '@/domains/booking/lib/reservationsApi'
import { resolveGuestBreakdown } from '@/domains/booking/lib/guestBreakdown'
import { bookingStatusBadge, CHECKED_IN_STATUS } from '@/domains/booking/lib/statusBadge'

// ─── Constants ────────────────────────────────────────────────────────────────

const SOURCE_CONFIG: Record<string, { key: 'direct' | 'airbnb' | 'booking' | 'manual'; cls: string }> = {
  DIRECT:  { key: 'direct',  cls: 'bg-emerald-500/10 text-emerald-400' },
  AIRBNB:  { key: 'airbnb',  cls: 'bg-orange-500/10 text-orange-400'  },
  BOOKING: { key: 'booking', cls: 'bg-blue-500/10 text-blue-400'      },
  MANUAL:  { key: 'manual',  cls: 'bg-wash text-text-muted'   },
}

const ROOM_TYPE_CONFIG: Record<string, { key: 'entirePlace' | 'double' | 'single' | 'twin' | 'suite' | 'juniorSuite' | 'family' | 'studio'; cls: string }> = {
  ENTIRE_PLACE:  { key: 'entirePlace', cls: 'bg-primary text-background'          },
  DOUBLE:        { key: 'double',      cls: 'bg-wash text-text-main'       },
  SINGLE:        { key: 'single',      cls: 'bg-wash text-text-main'       },
  TWIN:          { key: 'twin',        cls: 'bg-wash text-text-main'       },
  SUITE:         { key: 'suite',       cls: 'bg-purple-500/10 text-purple-400'      },
  JUNIOR_SUITE:  { key: 'juniorSuite', cls: 'bg-purple-500/10 text-purple-400'      },
  FAMILY:        { key: 'family',      cls: 'bg-wash text-text-main'       },
  STUDIO:        { key: 'studio',      cls: 'bg-wash text-text-main'       },
}

const PROPERTY_TYPE_CONFIG: Record<string, { key: 'apartment' | 'house' | 'villa' | 'studio' | 'room'; cls: string }> = {
  APARTMENT: { key: 'apartment', cls: 'bg-wash text-text-main' },
  HOUSE:     { key: 'house',     cls: 'bg-wash text-text-main' },
  VILLA:     { key: 'villa',     cls: 'bg-wash text-text-main' },
  STUDIO:    { key: 'studio',    cls: 'bg-wash text-text-main' },
  ROOM:      { key: 'room',      cls: 'bg-wash text-text-main' },
}

/** Refusals the API names by code, shown translated. */
const REFUSAL_KEYS = {
  PAYMENT_IN_PROGRESS: 'table.cancelRefusedPaid',
  PAYMENT_UNVERIFIED: 'table.cancelRefusedUnverified',
  PAYMENT_MISMATCH: 'table.cancelRefusedMismatch',
} as const

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtEstadia(
  checkIn: string,
  checkOut: string,
  nights: number,
  locale: string,
  sameMonth: (v: { checkInDay: string; checkOutDay: string; checkInMonth: string; nights: number }) => string,
  differentMonth: (v: { checkInDay: string; checkInMonth: string; checkOutDay: string; checkOutMonth: string; nights: number }) => string,
): string {
  const ci = new Date(checkIn)
  const co = new Date(checkOut)
  const dayFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone: 'UTC' })
  const monFmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
  const ciDay = dayFmt.format(ci)
  const coDay = dayFmt.format(co)
  const ciMon = monFmt.format(ci).replace('.', '')
  const coMon = monFmt.format(co).replace('.', '')
  if (ci.getUTCMonth() === co.getUTCMonth()) {
    return sameMonth({ checkInDay: ciDay, checkOutDay: coDay, checkInMonth: ciMon, nights })
  }
  return differentMonth({ checkInDay: ciDay, checkInMonth: ciMon, checkOutDay: coDay, checkOutMonth: coMon, nights })
}

function isToday(isoStr: string): boolean {
  const d = new Date(isoStr)
  const t = new Date()
  return (
    d.getUTCFullYear() === t.getUTCFullYear() &&
    d.getUTCMonth()    === t.getUTCMonth()    &&
    d.getUTCDate()     === t.getUTCDate()
  )
}

function getActions(booking: BookingRow) {
  const checkInDate = new Date(booking.checkIn)
  const now = new Date()
  now.setUTCHours(0, 0, 0, 0)
  checkInDate.setUTCHours(0, 0, 0, 0)

  if (booking.status === 'PENDING') return { view: true, cancel: true }

  if (booking.status === 'CONFIRMED') {
    // Currently staying — checked in but not checked out
    if (booking.checkedInAt && !booking.checkedOutAt) {
      return { view: true, checkout: true }
    }
    // Future booking
    if (checkInDate > now) return { view: true }
    // Today's arrivals or past (not yet checked in)
    return { view: true, checkin: true }
  }

  return { view: true }
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  bookings:     BookingRow[]
  total:        number
  page:         number
  totalPages:   number
  statusFilter: string
  search:       string
  propertyId:   string
  dateRange:    string
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ReservationsTable({
  bookings,
  total,
  page,
  totalPages,
  statusFilter,
  search,
  propertyId,
  dateRange,
}: Props) {
  const t = useTranslations('Dashboard.booking')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  const [checkInBooking, setCheckInBooking]   = useState<BookingRow | null>(null)
  const [detailBooking,  setDetailBooking]    = useState<BookingRow | null>(null)
  const [localStatuses,  setLocalStatuses]    = useState<Record<string, string>>({})

  function paginationHref(p: number) {
    const sp = new URLSearchParams()
    if (statusFilter) sp.set('status', statusFilter)
    if (search)       sp.set('search', search)
    if (propertyId)   sp.set('propertyId', propertyId)
    if (dateRange)    sp.set('dateRange', dateRange)
    if (p > 1)        sp.set('page', String(p))
    return `?${sp.toString()}`
  }

  async function updateReservation(
    booking: BookingRow,
    body: Parameters<typeof patchReservation>[1],
    nextStatus: string,
  ): Promise<boolean> {
    try {
      await patchReservation(booking.id, body, tCommon('error'))
    } catch (err) {
      const code = (err as { code?: string }).code
      const refusal = REFUSAL_KEYS[code as keyof typeof REFUSAL_KEYS]
      sileo.error({
        title:       t('table.updateError'),
        description: refusal ? t(refusal) : errorMessage(err, tCommon('error')),
      })
      return false
    }
    setLocalStatuses((prev) => ({ ...prev, [booking.id]: nextStatus }))
    return true
  }

  async function handleCancel(booking: BookingRow) {
    if (!window.confirm(t('table.cancelConfirm', { name: booking.guestName }))) return
    await updateReservation(booking, { status: 'CANCELLED' }, 'CANCELLED')
  }

  async function handleCheckOut(booking: BookingRow) {
    if (!window.confirm(t('table.checkoutConfirm', { name: booking.guestName }))) return
    if (await updateReservation(booking, { action: 'checkout' }, 'COMPLETED')) {
      startTransition(() => router.refresh())
    }
  }

  function handleCheckInConfirm(bookingId: string) {
    setLocalStatuses((prev) => ({ ...prev, [bookingId]: CHECKED_IN_STATUS }))
    startTransition(() => router.refresh())
  }

  return (
    <>
      {/* Check-in modal */}
      {checkInBooking && (
        <CheckInModal
          booking={checkInBooking}
          isOpen={true}
          onClose={() => setCheckInBooking(null)}
          onConfirm={handleCheckInConfirm}
        />
      )}

      {/* Booking detail modal */}
      {detailBooking && (
        <BookingDetailModal
          booking={detailBooking}
          isOpen={true}
          onClose={() => setDetailBooking(null)}
        />
      )}

      {bookings.length === 0 ? (
        <div className="p-16 text-center">
          <span className="material-symbols-outlined text-4xl text-text-muted">event_busy</span>
          <p className="text-text-muted mt-2 font-medium">{t('table.empty')}</p>
          {(search || statusFilter || propertyId || dateRange) && (
            <Link
              href="/dashboard/reservations"
              className="mt-4 inline-block text-sm font-bold text-primary hover:underline"
            >
              {t('table.clearFilters')}
            </Link>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-wash">
              <tr>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thId')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thClient')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thStay')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thUnit')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thPax')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thChannel')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thStatus')}</th>
                <th className="px-5 py-4 text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('table.thActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {bookings.map((res) => {
                const effectiveStatus = localStatuses[res.id] ?? res.status
                const badge = bookingStatusBadge(effectiveStatus)
                const statusCfg = {
                  label: badge.labelKey ? tCommon(`bookingStatus.${badge.labelKey}`) : effectiveStatus,
                  cls:   badge.cls,
                }
                const sourceRaw = SOURCE_CONFIG[res.source]
                const sourceCfg = sourceRaw
                  ? { label: sourceRaw.key === 'direct' ? t('table.sourceDirect') : tCommon(`source.${sourceRaw.key}`), cls: sourceRaw.cls }
                  : { label: res.source, cls: 'bg-wash text-text-main' }
                const actions    = getActions({ ...res, status: effectiveStatus })
                const todayArrival = res.status === 'CONFIRMED' && isToday(res.checkIn) && !res.checkedInAt

                // Unit display
                const unitName = res.room?.name ?? res.property.title
                const roomRaw = res.room ? ROOM_TYPE_CONFIG[res.room.type] : undefined
                const propRaw = !res.room ? PROPERTY_TYPE_CONFIG[res.property.type] : undefined
                const unitType = res.room
                  ? (roomRaw ? { label: t(`table.roomTypes.${roomRaw.key}`), cls: roomRaw.cls } : { label: res.room.type, cls: 'bg-wash text-text-main' })
                  : (propRaw ? { label: t(`table.propertyTypes.${propRaw.key}`), cls: propRaw.cls } : { label: res.property.type, cls: 'bg-wash text-text-main' })

                return (
                  <tr
                    key={res.id}
                    className={`hover:bg-wash transition-colors ${todayArrival ? 'border-l-4 border-primary' : ''}`}
                  >
                    {/* ID */}
                    <td className="px-5 py-4 font-mono font-bold text-text-main text-sm">
                      #{res.confirmationCode.slice(-6)}
                    </td>

                    {/* Cliente */}
                    <td className="px-5 py-4">
                      <p className="font-semibold text-text-main text-sm">{res.guestName}</p>
                      <p className="text-[11px] text-text-muted">{res.guestEmail}</p>
                      <button type="button" onClick={() => setDetailBooking(res)} className="block text-left">
                        <AccessBadge access={res.access} />
                      </button>
                    </td>

                    {/* Estadia */}
                    <td className="px-5 py-4 text-sm text-text-main whitespace-nowrap">
                      {fmtEstadia(res.checkIn, res.checkOut, res.nights, locale, (v) => t('table.staySameMonth', v), (v) => t('table.stayDifferentMonth', v))}
                    </td>

                    {/* Unidade */}
                    <td className="px-5 py-4">
                      <p className="text-sm font-medium text-text-main">{unitName}</p>
                      <span className={`mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${unitType.cls}`}>
                        {unitType.label}
                      </span>
                    </td>

                    {/* Pax */}
                    <td className="px-5 py-4 text-sm text-text-main text-center">
                      {t('table.pax', { count: res.guestCount })}
                      {res.children > 0 && (
                        <p className="text-[11px] text-text-muted">
                          {t('table.paxBreakdown', {
                            adults: resolveGuestBreakdown({
                              adults: res.adults,
                              children: res.children,
                              guestCount: res.guestCount,
                            }).adults,
                            children: res.children,
                          })}
                        </p>
                      )}
                    </td>

                    {/* Canal */}
                    <td className="px-5 py-4">
                      <span className={`text-xs font-bold px-2 py-1 rounded-full ${sourceCfg.cls}`}>
                        {sourceCfg.label}
                      </span>
                    </td>

                    {/* Estado */}
                    <td className="px-5 py-4">
                      <span className={`text-xs font-bold px-3 py-1 rounded-full ${statusCfg.cls}`}>
                        {statusCfg.label}
                      </span>
                    </td>

                    {/* Ações */}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1.5">
                        {/* Ver */}
                        <button
                          onClick={() => setDetailBooking(res)}
                          className="p-1.5 hover:bg-wash rounded-lg text-text-muted hover:text-text-main transition-all"
                          title={t('table.view')}
                        >
                          <span className="material-symbols-outlined text-lg">visibility</span>
                        </button>

                        {/* Check-in */}
                        {actions.checkin && (
                          <button
                            onClick={() => setCheckInBooking(res)}
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                              todayArrival
                                ? 'bg-primary text-background hover:bg-primary/90'
                                : 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/15'
                            }`}
                            title={t('table.doCheckin')}
                          >
                            <span className="material-symbols-outlined text-sm">login</span>
                            Check-in
                          </button>
                        )}

                        {/* Check-out */}
                        {actions.checkout && (
                          <button
                            onClick={() => handleCheckOut(res)}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-wash text-text-main hover:bg-wash-strong transition-all"
                            title={t('table.doCheckout')}
                          >
                            <span className="material-symbols-outlined text-sm">logout</span>
                            Check-out
                          </button>
                        )}

                        {/* Cancelar */}
                        {actions.cancel && (
                          <button
                            onClick={() => handleCancel(res)}
                            className="p-1.5 hover:bg-red-500/10 rounded-lg text-text-muted hover:text-red-400 transition-all"
                            title={t('table.cancelBooking')}
                          >
                            <span className="material-symbols-outlined text-lg">cancel</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="px-8 py-4 border-t border-line flex items-center justify-between text-sm">
          <p className="text-text-muted">
            {t('table.pagination', { page, totalPages, total })}
          </p>
          <div className="flex gap-2">
            {page > 1 && (
              <Link
                href={paginationHref(page - 1)}
                className="px-3 py-1.5 border border-line rounded-lg hover:bg-wash font-medium"
              >
                {t('table.previous')}
              </Link>
            )}
            {page < totalPages && (
              <Link
                href={paginationHref(page + 1)}
                className="px-3 py-1.5 border border-line rounded-lg hover:bg-wash font-medium"
              >
                {t('table.next')}
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  )
}
