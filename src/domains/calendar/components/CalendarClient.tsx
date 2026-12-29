'use client'

import { useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { sileo } from 'sileo'
import {
  format, addMonths, subMonths, startOfMonth, endOfMonth,
  startOfWeek, endOfWeek, eachDayOfInterval,
  isSameMonth, isToday, addWeeks, subWeeks,
  addDays, subDays,
} from 'date-fns'
import { enUS, es as esLocale, pt } from 'date-fns/locale'
import { useLocale, useTranslations } from 'next-intl'
import {
  BLOCK_REASON_CODES,
  encodeBlockReason,
  formatBlockReason,
  type BlockReasonCode,
} from '@/domains/calendar/lib/blockReasons'
import type {
  CalendarBooking, CalendarBlockedDate, CalendarProperty, CalendarRoom,
} from '@/app/dashboard/calendar/page'

// ─── Constants ────────────────────────────────────────────────────────────────

function dateFnsLocale(locale: string) {
  if (locale === 'en') return enUS
  if (locale === 'es') return esLocale
  return pt
}

function datePattern(locale: string, dayMonth: string, full: string) {
  if (locale === 'pt') return full
  return dayMonth
}

const STATUS_STYLE: Record<string, { bg: string; border: string; text: string; line?: boolean }> = {
  CONFIRMED: { bg: 'bg-emerald-500/15', border: 'border-l-emerald-500', text: 'text-emerald-300' },
  PENDING:   { bg: 'bg-amber-500/15',   border: 'border-l-amber-500',   text: 'text-amber-300'   },
  CANCELLED: { bg: 'bg-red-500/15',     border: 'border-l-red-400',     text: 'text-red-400', line: true },
}

const STATUS_KEY: Record<string, 'confirmed' | 'pending' | 'cancelled'> = {
  CONFIRMED: 'confirmed',
  PENDING:   'pending',
  CANCELLED: 'cancelled',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtCurrency(n: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(n)
}

function fmtDate(dateStr: string, locale: string, dfLocale: ReturnType<typeof dateFnsLocale>) {
  return format(new Date(dateStr + 'T00:00:00'), datePattern(locale, 'd MMMM', "d 'de' MMMM"), { locale: dfLocale })
}

function bookingsForDay(bookings: CalendarBooking[], dateStr: string) {
  return bookings.filter((b) => b.checkIn <= dateStr && b.checkOut > dateStr)
}

function blocksForDay(blocked: CalendarBlockedDate[], dateStr: string) {
  return blocked.filter((b) => b.date === dateStr)
}

/** The block that closes the whole view: one room's block does not close the all-rooms view. */
function blockedForDay(blocked: CalendarBlockedDate[], dateStr: string, roomSelected: boolean) {
  return blocksForDay(blocked, dateStr).find((b) => roomSelected || b.type === 'property') ?? null
}

function blockLabel(block: CalendarBlockedDate, t: (key: string) => string) {
  const reason = block.reason ? formatBlockReason(block.reason, t) : t('blocked')
  return block.roomName ? `${block.roomName} · ${reason}` : reason
}

function daysInRange(start: string, end: string): number {
  const s = new Date(start + 'T00:00:00Z')
  const e = new Date(end   + 'T00:00:00Z')
  return Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1)
}

/** Returns lo/hi pair for a range (handles reversed selection) */
function normalizeRange(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a]
}

// ─── Range highlight helpers (pure functions) ─────────────────────────────────

function getRangeClasses(
  dateStr: string,
  rangeStart: string | null,
  effectiveEnd: string | null,
): { isEndpoint: boolean; isInRange: boolean } {
  if (!rangeStart) return { isEndpoint: false, isInRange: false }
  const [lo, hi] = normalizeRange(rangeStart, effectiveEnd ?? rangeStart)
  const isEndpoint = dateStr === lo || dateStr === hi
  const isInRange  = dateStr > lo && dateStr < hi
  return { isEndpoint, isInRange }
}

// ─── Booking Detail Modal ─────────────────────────────────────────────────────

function BookingModal({ booking, onClose }: { booking: CalendarBooking; onClose: () => void }) {
  const t = useTranslations('Dashboard.calendar')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const dfLocale = dateFnsLocale(locale)
  const s = STATUS_STYLE[booking.status] ?? STATUS_STYLE.PENDING
  const statusLabel = STATUS_KEY[booking.status] ? t(`status.${STATUS_KEY[booking.status]}`) : booking.status
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className="relative bg-surface rounded-2xl shadow-xl w-full max-w-sm p-4 sm:p-6 space-y-4 min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-widest text-text-muted mb-0.5">
              {booking.confirmationCode}
            </p>
            <h3 className="text-lg font-bold text-text-main break-words">{booking.guestName}</h3>
            {booking.roomName && <p className="text-sm text-text-muted break-words">{booking.roomName}</p>}
          </div>
          <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${s.bg} ${s.text}`}>
            {statusLabel}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-sm [&>*]:min-w-0">
          <div className="bg-wash rounded-xl p-3">
            <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-0.5">{t('modal.checkIn')}</p>
            <p className="font-semibold text-text-main break-words">
              {format(new Date(booking.checkIn + 'T00:00:00'), 'dd MMM yyyy', { locale: dfLocale })}
            </p>
          </div>
          <div className="bg-wash rounded-xl p-3">
            <p className="text-[10px] font-bold text-text-muted uppercase tracking-wider mb-0.5">{t('modal.checkOut')}</p>
            <p className="font-semibold text-text-main break-words">
              {format(new Date(booking.checkOut + 'T00:00:00'), 'dd MMM yyyy', { locale: dfLocale })}
            </p>
          </div>
        </div>

        <div className="space-y-1.5 text-sm text-text-main">
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-sm text-text-muted shrink-0">mail</span>
            <span className="min-w-0 break-all">{booking.guestEmail}</span>
          </div>
          {booking.guestPhone && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="material-symbols-outlined text-sm text-text-muted shrink-0">phone</span>
              <span className="min-w-0 break-words">{booking.guestPhone}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-sm text-text-muted">group</span>
            {t('guests', { count: booking.guestCount })}
            &nbsp;·&nbsp;{t('nights', { count: booking.nights })}
          </div>
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-sm text-text-muted">payments</span>
            {fmtCurrency(booking.totalPrice, locale)}
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-sm text-text-muted shrink-0">home</span>
            <span className="min-w-0 break-words">{booking.propertyTitle}</span>
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2.5 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors"
        >
          {tCommon('close')}
        </button>
      </div>
    </div>
  )
}

// ─── Block Range Modal ────────────────────────────────────────────────────────

function BlockRangeModal({
  start, end,
  properties, rooms,
  propertyIdFilter, roomIdFilter,
  onClose, onBlocked,
}: {
  start:            string
  end:              string
  properties:       CalendarProperty[]
  rooms:            CalendarRoom[]
  propertyIdFilter: string
  roomIdFilter:     string
  onClose:          () => void
  onBlocked:        (count: number) => void
}) {
  const t = useTranslations('Dashboard.calendar')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const dfLocale = dateFnsLocale(locale)
  const [editStart,  setEditStart]  = useState(start)
  const [editEnd,    setEditEnd]    = useState(end)
  const [propId,     setPropId]     = useState(propertyIdFilter || properties[0]?.id || '')
  const [roomId,     setRoomId]     = useState(roomIdFilter)
  const [reasonKey,  setReasonKey]  = useState<BlockReasonCode>('owner_use')
  const [notes,      setNotes]      = useState('')
  const [loading,    setLoading]    = useState(false)

  const selectedProp = properties.find((p) => p.id === propId)
  const count        = editStart && editEnd && editEnd >= editStart
    ? daysInRange(editStart, editEnd)
    : 0

  async function handleBlock() {
    if (!propId) {
      sileo.error({ 
        title: t('blockModal.selectPropertyTitle'),
        description: t('blockModal.selectPropertyDesc')
      })
      return 
    }
    if (!editStart || !editEnd || editEnd < editStart) {
      sileo.error({ 
        title: t('blockModal.invalidDatesTitle'),
        description: t('blockModal.invalidDatesDesc')
      })
      return 
    }
    setLoading(true)

    const reason = encodeBlockReason(reasonKey, notes)

    const blockPromise = async () => {
      const res = await fetch('/api/calendar/block', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: propId,
          startDate:  editStart,
          endDate:    editEnd,
          reason:     reason || undefined,
          roomId:     roomId || undefined,
        }),
      })
      const json = await res.json() as { data: { count: number } | null; error: string | null }
      
      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : t('blockModal.blockErrorFallback'))
      }
      
      onBlocked(json.data?.count ?? count)
      onClose()
      return json.data
    }

    sileo.promise(blockPromise(), {
      loading: { title: t('blockModal.blockingToast') },
      success: { 
        title: t('blockModal.blockedTitle'), 
        description: t('blockModal.blockedDesc', { count }) 
      },
      error: (err) => ({
        title: t('blockModal.blockErrorTitle'),
        description: err instanceof Error ? err.message : t('blockModal.tryLater')
      })
    })
    .finally(() => setLoading(false))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className="relative bg-surface rounded-2xl shadow-xl w-full max-w-[460px] overflow-hidden min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-line">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-text-main break-words">{t('blockModal.title')}</h3>
            {count > 0 && (
              <p className="text-xs text-text-muted mt-0.5 capitalize break-words">
                {fmtDate(editStart, locale, dfLocale)} → {fmtDate(editEnd, locale, dfLocale)} &middot; {t('dayCount', { count })}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label={tCommon('close')}
            className="p-2 shrink-0 rounded-lg text-text-muted hover:text-text-main hover:bg-wash transition-colors"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        <div className="px-4 sm:px-6 py-5 space-y-4">
          {/* Date range (editable — useful on mobile) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label htmlFor="calendarclient-1" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                {t('blockModal.startLabel')}
              </label>
              <input id="calendarclient-1"
                type="date"
                value={editStart}
                onChange={(e) => setEditStart(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="calendarclient-2" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                {t('blockModal.endLabel')}
              </label>
              <input id="calendarclient-2"
                type="date"
                min={editStart}
                value={editEnd}
                onChange={(e) => setEditEnd(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          {/* Property select */}
          {properties.length > 1 && (
            <div>
              <label htmlFor="calendarclient-3" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                {t('blockModal.propertyLabel')}
              </label>
              <select id="calendarclient-3"
                value={propId}
                onChange={(e) => { setPropId(e.target.value); setRoomId('') }}
                className={selectCls}
              >
                <option value="">{t('blockModal.select')}</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </div>
          )}

          {/* Room select — only if current property has rooms and rooms are loaded */}
          {selectedProp?.hasRooms && rooms.length > 0 && (
            <div>
              <label htmlFor="calendarclient-4" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                {t('blockModal.roomLabel')}
              </label>
              <select id="calendarclient-4"
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className={selectCls}
              >
                <option value="">{t('blockModal.allRooms')}</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Reason */}
          <div>
            <label htmlFor="calendarclient-5" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
              {t('blockModal.reasonLabel')}
            </label>
            <select id="calendarclient-5"
              value={reasonKey}
              onChange={(e) => setReasonKey(e.target.value as BlockReasonCode)}
              className={selectCls}
            >
              {BLOCK_REASON_CODES.map((code) => (
                <option key={code} value={code}>{t(`reasons.${code}`)}</option>
              ))}
            </select>
          </div>

          {/* Notes — only if "Outro" */}
          {reasonKey === 'other' && (
            <div>
              <label htmlFor="calendarclient-6" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                {t('blockModal.notesLabel')}
              </label>
              <textarea id="calendarclient-6"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('blockModal.notesPlaceholder')}
                className={`${inputCls} resize-none`}
              />
            </div>
          )}

        </div>

        <div className="flex flex-wrap gap-3 px-4 sm:px-6 py-4 border-t border-line">
          <button
            onClick={onClose}
            className="flex-1 min-w-0 py-2.5 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors"
          >
            {tCommon('cancel')}
          </button>
          <button
            onClick={handleBlock}
            disabled={loading || !propId || count === 0}
            className="flex-1 min-w-0 py-2.5 rounded-xl bg-primary text-background text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loading
              ? <><span className="material-symbols-outlined text-base animate-spin">progress_activity</span> {t('blockModal.blocking')}</>
              : <><span className="material-symbols-outlined text-base">lock</span> {t('blockModal.blockButton')}</>
            }
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Unblock Day Modal ────────────────────────────────────────────────────────

function UnblockDayModal({
  blocked,
  onClose,
  onUnblocked,
}: {
  blocked:     CalendarBlockedDate
  onClose:     () => void
  onUnblocked: () => void
}) {
  const t = useTranslations('Dashboard.calendar')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const dfLocale = dateFnsLocale(locale)
  const [loading, setLoading] = useState(false)

  async function handleUnblock() {
    setLoading(true)
    
    const unblockPromise = async () => {
      const res = await fetch(
        `/api/calendar/block/${blocked.id}?type=${blocked.type}`,
        { method: 'DELETE' },
      )
      if (!res.ok) throw new Error(t('unblockModal.errorFallback'))
      
      onUnblocked()
      onClose()
      return true
    }

    sileo.promise(unblockPromise(), {
      loading: { title: t('unblockModal.unblocking') },
      success: { 
        title: t('unblockModal.unlockedTitle'), 
        description: t('unblockModal.unlockedDesc') 
      },
      error: (err) => ({
        title: t('unblockModal.unblockError'),
        description: err instanceof Error ? err.message : t('unblockModal.tryAgain')
      })
    })
    .finally(() => setLoading(false))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className="relative bg-surface rounded-2xl shadow-xl w-full max-w-sm p-4 sm:p-6 space-y-4 min-w-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-text-main break-words">{t('unblockModal.title')}</h3>
            <p className="text-sm text-text-muted capitalize mt-0.5">
              {fmtDate(blocked.date, locale, dfLocale)}
            </p>
            {blocked.roomName && <p className="text-sm text-text-muted break-words">{blocked.roomName}</p>}
          </div>
          <div className="w-10 h-10 shrink-0 rounded-full bg-wash flex items-center justify-center">
            <span className="material-symbols-outlined text-text-muted">lock</span>
          </div>
        </div>

        <div className="bg-wash rounded-xl px-4 py-3 space-y-1">
          <p className="text-xs font-bold text-text-muted uppercase tracking-wider">{t('unblockModal.reasonLabel')}</p>
          <p className="text-sm text-text-main break-words">{formatBlockReason(blocked.reason, t) || '—'}</p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={onClose}
            className="flex-1 min-w-0 py-2.5 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors"
          >
            {tCommon('cancel')}
          </button>
          <button
            onClick={handleUnblock}
            disabled={loading}
            className="flex-1 min-w-0 py-2.5 rounded-xl bg-red-600 text-text-main text-sm font-semibold hover:bg-red-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {loading
              ? '…'
              : <><span className="material-symbols-outlined text-base">lock_open</span> {t('unblockModal.unlockButton')}</>
            }
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Month Grid ───────────────────────────────────────────────────────────────

function MonthGrid({
  monthDate, bookings, blockedDates,
  onBookingClick, onDayClick, onDayHover, onGridLeave,
  rangeStart, rangeEnd, rangeHover, selecting, roomSelected,
}: {
  monthDate:      Date
  bookings:       CalendarBooking[]
  blockedDates:   CalendarBlockedDate[]
  onBookingClick: (b: CalendarBooking) => void
  onDayClick:     (dateStr: string, blocked: CalendarBlockedDate | null) => void
  onDayHover:     (dateStr: string) => void
  onGridLeave:    () => void
  rangeStart:     string | null
  rangeEnd:       string | null
  rangeHover:     string | null
  selecting:      boolean
  roomSelected:   boolean
}) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const weekdayFmt = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  const dayLabels = Array.from({ length: 7 }, (_, i) => weekdayFmt.format(new Date(2024, 0, 1 + i)).replace('.', ''))
  const monthStart = startOfMonth(monthDate)
  const monthEnd   = endOfMonth(monthDate)
  const gridStart  = startOfWeek(monthStart, { weekStartsOn: 1 })
  const gridEnd    = endOfWeek(monthEnd,   { weekStartsOn: 1 })
  const gridDays   = eachDayOfInterval({ start: gridStart, end: gridEnd })

  const effectiveEnd = rangeEnd ?? rangeHover

  return (
    <div className="bg-surface rounded-2xl border border-line shadow-sm overflow-hidden min-w-0">
      {/* Day headers */}
      <div className="grid grid-cols-7 bg-wash border-b border-line [&>*]:min-w-0">
        {dayLabels.map((label) => (
          <div key={label} className="py-2 sm:py-3 px-0.5 text-center text-[10px] sm:text-[11px] font-bold text-text-muted uppercase tracking-wider truncate">
            {label}
          </div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7" onMouseLeave={onGridLeave}>
        {gridDays.map((day) => {
          const dateStr  = format(day, 'yyyy-MM-dd')
          const inMonth  = isSameMonth(day, monthDate)
          const today    = isToday(day)
          const dayBkgs  = bookingsForDay(bookings, dateStr)
          const dayBlocks = blocksForDay(blockedDates, dateStr)
          const blocked  = blockedForDay(blockedDates, dateStr, roomSelected)
          const { isEndpoint, isInRange } = getRangeClasses(dateStr, rangeStart, effectiveEnd)
          const maxVisible = 3

          let cellBg = ''
          if (isEndpoint)      cellBg = 'bg-primary/20'
          else if (isInRange)  cellBg = 'bg-primary/10'
          else if (blocked)    cellBg = 'bg-wash'
          else if (!inMonth)   cellBg = 'bg-wash'

          const cursorCls = selecting ? 'cursor-crosshair' : 'cursor-pointer'

          let dayNumBg = ''
          if (isEndpoint)    dayNumBg = 'bg-primary text-background'
          else if (today)    dayNumBg = 'bg-primary text-background'
          else if (inMonth)  dayNumBg = 'text-text-main'
          else               dayNumBg = 'text-text-muted'

          return (
            <div
              key={dateStr}
              onClick={() => onDayClick(dateStr, blocked)}
              onMouseEnter={() => onDayHover(dateStr)}
              className={`min-w-0 min-h-[72px] sm:min-h-[100px] p-0.5 sm:p-1.5 border-r border-b border-line transition-colors group
                ${cellBg}
                ${!isEndpoint && !isInRange && !blocked && inMonth ? 'hover:bg-wash' : ''}
                ${cursorCls}
              `}
            >
              <div className="flex items-center justify-between gap-0.5 mb-1 min-w-0">
                <span className={`text-[11px] sm:text-sm font-bold w-5 h-5 sm:w-7 sm:h-7 shrink-0 flex items-center justify-center rounded-full ${dayNumBg}`}>
                  {format(day, 'd')}
                </span>
                {blocked && !isEndpoint && (
                  <span
                    className="material-symbols-outlined text-[11px] sm:text-sm shrink-0 text-text-muted"
                    title={blocked.reason ? formatBlockReason(blocked.reason, t) : t('blocked')}
                  >
                    lock
                  </span>
                )}
                {isEndpoint && !rangeEnd && (
                  <span className="material-symbols-outlined text-[10px] sm:text-xs shrink-0 text-primary opacity-70">
                    radio_button_checked
                  </span>
                )}
              </div>

              {!isEndpoint && !isInRange && dayBlocks.slice(0, maxVisible).map((block) => (
                <button
                  type="button"
                  key={block.id}
                  onClick={(e) => { e.stopPropagation(); onDayClick(dateStr, block) }}
                  title={blockLabel(block, t)}
                  className="block w-full mb-0.5 px-1 sm:px-1.5 py-0.5 rounded text-left text-[9px] sm:text-[10px] font-semibold text-text-muted bg-wash-strong truncate"
                >
                  {blockLabel(block, t)}
                </button>
              ))}
              {!isEndpoint && !isInRange && dayBlocks.length > maxVisible && (
                <p className="mb-1 text-[9px] sm:text-[10px] text-text-muted font-medium px-0.5 sm:px-1 truncate">
                  {t('moreDays', { count: dayBlocks.length - maxVisible })}
                </p>
              )}

              <div className="space-y-0.5 min-w-0">
                {dayBkgs.slice(0, maxVisible).map((b) => {
                  const s = STATUS_STYLE[b.status] ?? STATUS_STYLE.PENDING
                  return (
                    <div
                      key={b.id}
                      onClick={(e) => { e.stopPropagation(); onBookingClick(b) }}
                      className={`min-w-0 px-1 sm:px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-semibold truncate border-l-2 cursor-pointer
                        hover:opacity-80 transition-opacity
                        ${s.bg} ${s.border} ${s.text}
                        ${s.line ? 'line-through' : ''}
                      `}
                      title={`${b.guestName}${b.roomName ? ` · ${b.roomName}` : ''}`}
                    >
                      {b.guestName}
                      {b.roomName && <span className="opacity-60 ml-1">· {b.roomName}</span>}
                    </div>
                  )
                })}
                {dayBkgs.length > maxVisible && (
                  <p className="text-[9px] sm:text-[10px] text-text-muted font-medium px-0.5 sm:px-1 truncate">
                    {t('moreDays', { count: dayBkgs.length - maxVisible })}
                  </p>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Week Grid ────────────────────────────────────────────────────────────────

function WeekGrid({
  weekStart, bookings, blockedDates,
  onBookingClick, onDayClick, onDayHover, onGridLeave,
  rangeStart, rangeEnd, rangeHover, selecting, roomSelected,
}: {
  weekStart:      Date
  bookings:       CalendarBooking[]
  blockedDates:   CalendarBlockedDate[]
  onBookingClick: (b: CalendarBooking) => void
  onDayClick:     (dateStr: string, blocked: CalendarBlockedDate | null) => void
  onDayHover:     (dateStr: string) => void
  onGridLeave:    () => void
  rangeStart:     string | null
  rangeEnd:       string | null
  rangeHover:     string | null
  selecting:      boolean
  roomSelected:   boolean
}) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const dfLocale = dateFnsLocale(locale)
  const days         = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const effectiveEnd = rangeEnd ?? rangeHover

  return (
    <div className="bg-surface rounded-2xl border border-line shadow-sm overflow-hidden min-w-0">
      <div className="grid grid-cols-7 bg-wash border-b border-line [&>*]:min-w-0">
        {days.map((day) => {
          const today = isToday(day)
          return (
            <div key={day.toISOString()} className={`min-w-0 py-2 sm:py-3 px-0.5 text-center ${today ? 'bg-surface/5' : ''}`}>
              <p className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-wider truncate ${today ? 'text-text-main' : 'text-text-muted'}`}>
                {format(day, 'EEE', { locale: dfLocale })}
              </p>
              <p className={`text-sm sm:text-lg font-extrabold ${today ? 'text-primary' : 'text-text-main'}`}>
                {format(day, 'd')}
              </p>
            </div>
          )
        })}
      </div>
      <div className="grid grid-cols-7 divide-x divide-line" onMouseLeave={onGridLeave}>
        {days.map((day) => {
          const dateStr  = format(day, 'yyyy-MM-dd')
          const today    = isToday(day)
          const dayBkgs  = bookingsForDay(bookings, dateStr)
          const dayBlocks = blocksForDay(blockedDates, dateStr)
          const blocked  = blockedForDay(blockedDates, dateStr, roomSelected)
          const { isEndpoint, isInRange } = getRangeClasses(dateStr, rangeStart, effectiveEnd)
          const cursorCls = selecting ? 'cursor-crosshair' : 'cursor-pointer'

          let cellBg = ''
          if (isEndpoint)     cellBg = 'bg-primary/20'
          else if (isInRange) cellBg = 'bg-primary/10'
          else if (blocked)   cellBg = 'bg-wash'
          else if (today)     cellBg = 'bg-surface/3'

          return (
            <div
              key={dateStr}
              onClick={() => onDayClick(dateStr, blocked)}
              onMouseEnter={() => onDayHover(dateStr)}
              className={`min-w-0 min-h-[140px] sm:min-h-[180px] p-1 sm:p-2 space-y-1 sm:space-y-1.5 transition-colors
                ${cellBg}
                ${!isEndpoint && !isInRange && !blocked ? 'hover:bg-wash' : ''}
                ${cursorCls}
              `}
            >
              {!isEndpoint && !isInRange && dayBlocks.map((block) => (
                <button
                  type="button"
                  key={block.id}
                  onClick={(e) => { e.stopPropagation(); onDayClick(dateStr, block) }}
                  title={blockLabel(block, t)}
                  className="w-full px-1 sm:px-2 py-1 rounded-lg text-left text-[9px] sm:text-[11px] font-semibold text-text-muted bg-wash-strong flex items-center gap-1 min-w-0"
                >
                  <span className="material-symbols-outlined text-[11px] sm:text-sm shrink-0">lock</span>
                  <span className="truncate">{blockLabel(block, t)}</span>
                </button>
              ))}
              {isEndpoint && (
                <div className="px-1 sm:px-2 py-1 rounded-lg text-[9px] sm:text-[11px] font-semibold text-background bg-primary flex items-center gap-1 min-w-0">
                  <span className="material-symbols-outlined text-[11px] sm:text-sm shrink-0">
                    {!rangeEnd ? 'radio_button_checked' : 'lock'}
                  </span>
                  <span className="truncate">{!rangeEnd ? t('start') : t('selected')}</span>
                </div>
              )}
              {isInRange && (
                <div className="px-1 sm:px-2 py-1 rounded-lg text-[9px] sm:text-[11px] font-semibold text-primary bg-primary/20 flex items-center gap-1 min-w-0">
                  <span className="material-symbols-outlined text-[11px] sm:text-sm shrink-0">horizontal_rule</span>
                  <span className="truncate">{t('selected')}</span>
                </div>
              )}
              {dayBkgs.map((b) => {
                const s = STATUS_STYLE[b.status] ?? STATUS_STYLE.PENDING
                return (
                  <div
                    key={b.id}
                    onClick={(e) => { e.stopPropagation(); onBookingClick(b) }}
                    className={`min-w-0 px-1.5 sm:px-2 py-1 sm:py-1.5 rounded-lg border-l-2 sm:border-l-4 cursor-pointer hover:opacity-80 transition-opacity
                      ${s.bg} ${s.border} ${s.text}
                    `}
                  >
                    <p className={`text-[11px] font-bold truncate ${s.line ? 'line-through' : ''}`}>
                      {b.guestName}
                    </p>
                    {b.roomName && <p className="text-[10px] opacity-60 truncate">{b.roomName}</p>}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Day View ─────────────────────────────────────────────────────────────────

function DayView({
  day, bookings, blockedDates, onBookingClick, onDayClick, roomSelected,
}: {
  roomSelected:   boolean
  day:            Date
  bookings:       CalendarBooking[]
  blockedDates:   CalendarBlockedDate[]
  onBookingClick: (b: CalendarBooking) => void
  onDayClick:     (dateStr: string, blocked: CalendarBlockedDate | null) => void
}) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const dfLocale = dateFnsLocale(locale)
  const dateStr    = format(day, 'yyyy-MM-dd')
  const dayBkgs    = bookingsForDay(bookings, dateStr)
  const dayBlocks  = blocksForDay(blockedDates, dateStr)
  const blocked    = blockedForDay(blockedDates, dateStr, roomSelected)
  const displayDate = format(day, datePattern(locale, 'EEEE, d MMMM yyyy', "EEEE, d 'de' MMMM yyyy"), { locale: dfLocale })

  return (
    <div className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-text-main capitalize min-w-0 break-words">{displayDate}</h3>
        <button
          onClick={() => onDayClick(dateStr, blocked)}
          className="text-xs font-semibold text-text-muted border border-line rounded-lg px-3 py-1.5 hover:bg-wash transition-colors flex items-center gap-1 shrink-0"
        >
          <span className="material-symbols-outlined text-sm">
            {blocked ? 'lock_open' : 'lock'}
          </span>
          {blocked ? t('unlock') : t('blockDay')}
        </button>
      </div>

      {dayBlocks.map((block) => (
        <button
          type="button"
          key={block.id}
          onClick={() => onDayClick(dateStr, block)}
          className="w-full text-left bg-wash rounded-xl px-4 py-3 flex items-center gap-2 text-text-main text-sm min-w-0"
        >
          <span className="material-symbols-outlined text-sm shrink-0">lock</span>
          <span className="min-w-0 break-words">{t('blockedLabel', { reason: blockLabel(block, t) })}</span>
        </button>
      ))}

      {dayBkgs.length === 0 && dayBlocks.length === 0 && (
        <p className="text-sm text-text-muted text-center py-8">{t('noBookingsDay')}</p>
      )}

      <div className="space-y-3">
        {dayBkgs.map((b) => {
          const s = STATUS_STYLE[b.status] ?? STATUS_STYLE.PENDING
          return (
            <div
              key={b.id}
              onClick={() => onBookingClick(b)}
              className={`p-4 rounded-xl border-l-4 cursor-pointer hover:shadow-sm transition-shadow ${s.bg} ${s.border}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={`font-bold text-sm break-words ${s.text} ${s.line ? 'line-through' : ''}`}>
                    {b.guestName}
                  </p>
                  {b.roomName && <p className="text-xs text-text-muted mt-0.5 break-words">{b.roomName}</p>}
                </div>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 ${s.bg} ${s.text}`}>
                  {STATUS_KEY[b.status] ? t(`status.${STATUS_KEY[b.status]}`) : b.status}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-text-muted">
                <span>{b.checkIn} → {b.checkOut}</span>
                <span>{t('nights', { count: b.nights })}</span>
                <span>{fmtCurrency(b.totalPrice, locale)}</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Shared input classes ─────────────────────────────────────────────────────

const inputCls  = 'w-full min-w-0 max-w-full border border-line rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary'
const selectCls = 'w-full min-w-0 max-w-full border border-line rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary bg-surface'

// ─── Main Component ───────────────────────────────────────────────────────────

type ViewMode = 'month' | 'week' | 'day'

interface Props {
  initialMonth:     string
  properties:       CalendarProperty[]
  rooms:            CalendarRoom[]
  bookings:         CalendarBooking[]
  blockedDates:     CalendarBlockedDate[]
  propertyIdFilter: string
  roomIdFilter:     string
}

export default function CalendarClient({
  initialMonth, properties, rooms, bookings, blockedDates,
  propertyIdFilter, roomIdFilter,
}: Props) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const dfLocale = dateFnsLocale(locale)
  const router = useRouter()

  const [view,      setView]      = useState<ViewMode>('month')
  const [focusDate, setFocusDate] = useState<Date>(() => new Date(initialMonth + '-01T00:00:00'))

  // Booking modal
  const [selectedBooking, setSelectedBooking] = useState<CalendarBooking | null>(null)

  // Range selection state
  const [rangeStart, setRangeStart] = useState<string | null>(null)
  const [rangeEnd,   setRangeEnd]   = useState<string | null>(null)
  const [rangeHover, setRangeHover] = useState<string | null>(null)
  const selecting = rangeStart !== null && rangeEnd === null

  // Modals
  const [blockRangeModal, setBlockRangeModal] = useState<{ start: string; end: string } | null>(null)
  const [unblockModal,    setUnblockModal]    = useState<CalendarBlockedDate | null>(null)

  function clearSelection() {
    setRangeStart(null)
    setRangeEnd(null)
    setRangeHover(null)
  }

  // Navigation
  const monthLabel = format(focusDate, datePattern(locale, 'MMMM yyyy', "MMMM 'de' yyyy"), { locale: dfLocale })

  function navigate(direction: 'prev' | 'next') {
    let next: Date
    if (view === 'month') {
      next = direction === 'prev' ? subMonths(focusDate, 1) : addMonths(focusDate, 1)
    } else if (view === 'week') {
      next = direction === 'prev' ? subWeeks(focusDate, 1) : addWeeks(focusDate, 1)
    } else {
      next = direction === 'prev' ? subDays(focusDate, 1) : addDays(focusDate, 1)
    }
    setFocusDate(next)
    router.push(buildUrl({ month: format(next, 'yyyy-MM') }))
  }

  function buildUrl(overrides: Record<string, string> = {}) {
    const p = new URLSearchParams()
    p.set('month', overrides.month ?? format(focusDate, 'yyyy-MM'))
    const pid = overrides.propertyId !== undefined ? overrides.propertyId : propertyIdFilter
    const rid = overrides.roomId     !== undefined ? overrides.roomId     : roomIdFilter
    if (pid) p.set('propertyId', pid)
    if (rid) p.set('roomId', rid)
    return `/dashboard/calendar?${p.toString()}`
  }

  function handlePropertyChange(e: React.ChangeEvent<HTMLSelectElement>) {
    clearSelection()
    router.push(buildUrl({ propertyId: e.target.value, roomId: '' }))
  }

  function handleRoomChange(e: React.ChangeEvent<HTMLSelectElement>) {
    clearSelection()
    router.push(buildUrl({ roomId: e.target.value }))
  }

  // Day click — range selection logic
  const handleDayClick = useCallback(
    (dateStr: string, blocked: CalendarBlockedDate | null) => {
      if (blocked) {
        // Click on blocked day: open unblock modal, reset selection
        setUnblockModal(blocked)
        clearSelection()
        return
      }

      if (!rangeStart) {
        // First click: start selection
        setRangeStart(dateStr)
        setRangeEnd(null)
        setRangeHover(null)
      } else if (dateStr === rangeStart) {
        // Click same day: treat as single-day range
        setRangeEnd(dateStr)
        setBlockRangeModal({ start: dateStr, end: dateStr })
      } else {
        // Second click: confirm range
        const [lo, hi] = normalizeRange(rangeStart, dateStr)
        setRangeStart(lo)
        setRangeEnd(hi)
        setRangeHover(null)
        setBlockRangeModal({ start: lo, end: hi })
      }
    },
    [rangeStart], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const handleDayHover = useCallback(
    (dateStr: string) => {
      if (rangeStart && !rangeEnd) setRangeHover(dateStr)
    },
    [rangeStart, rangeEnd],
  )

  const handleGridLeave = useCallback(() => {
    setRangeHover(null)
  }, [])

  const handleRefresh = useCallback(() => {
    router.refresh()
  }, [router])

  // Focus label
  let focusLabel = monthLabel
  if (view === 'week') {
    const wStart = startOfWeek(focusDate, { weekStartsOn: 1 })
    const wEnd   = endOfWeek(focusDate,   { weekStartsOn: 1 })
    focusLabel = `${format(wStart, 'd MMM', { locale: dfLocale })} – ${format(wEnd, 'd MMM yyyy', { locale: dfLocale })}`
  } else if (view === 'day') {
    focusLabel = format(focusDate, datePattern(locale, 'd MMMM yyyy', "d 'de' MMMM yyyy"), { locale: dfLocale })
  }

  return (
    <>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-extrabold text-text-main tracking-tight">{t('title')}</h2>
            <p className="text-sm text-text-muted mt-0.5">{t('subtitle')}</p>
          </div>

          {/* Quick actions */}
          <div className="flex flex-wrap items-center gap-2">
            {selecting ? (
              <button
                onClick={clearSelection}
                className="flex items-center gap-1.5 text-xs font-semibold text-text-main border border-line rounded-lg px-3 py-2 hover:bg-wash transition-colors"
              >
                <span className="material-symbols-outlined text-sm">close</span>
                {t('clearSelection')}
              </button>
            ) : (
              <button
                onClick={() => {
                  // Focus the calendar — user then clicks to start range
                  clearSelection()
                }}
                className="flex items-center gap-1.5 text-xs font-semibold text-primary border border-primary/30 rounded-lg px-3 py-2 hover:bg-primary/5 transition-colors"
              >
                <span className="material-symbols-outlined text-sm">lock</span>
                {t('blockPeriod')}
              </button>
            )}
          </div>
        </div>

        {/* Selection hint banner */}
        {rangeStart && !rangeEnd && (
          <div className="flex items-start justify-between gap-3 bg-primary/5 border border-primary/20 rounded-xl px-4 py-3 min-w-0">
            <div className="flex items-start gap-2 text-sm text-primary font-semibold min-w-0">
              <span className="material-symbols-outlined text-base shrink-0">touch_app</span>
              <span className="min-w-0 break-words">
                {t('selectionHintStart')} <strong className="capitalize">{fmtDate(rangeStart, locale, dfLocale)}</strong>
                {' '}{t('selectionHintRest')}
              </span>
            </div>
            <button
              onClick={clearSelection}
              className="p-1 shrink-0 rounded-lg text-primary/60 hover:text-primary hover:bg-primary/10 transition-colors"
              title={t('cancelSelection')}
              aria-label={t('cancelSelection')}
            >
              <span className="material-symbols-outlined text-base">close</span>
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="bg-surface rounded-2xl border border-line shadow-sm p-3 sm:p-4 flex flex-wrap items-center gap-4 min-w-0">
          {/* Navigation */}
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button onClick={() => navigate('prev')} className="p-2 shrink-0 rounded-lg hover:bg-wash transition-colors">
              <span className="material-symbols-outlined text-lg text-text-muted">chevron_left</span>
            </button>
            <span className="min-w-0 flex-1 text-center sm:min-w-[160px] sm:flex-none text-sm font-bold text-text-main capitalize break-words">
              {focusLabel}
            </span>
            <button onClick={() => navigate('next')} className="p-2 shrink-0 rounded-lg hover:bg-wash transition-colors">
              <span className="material-symbols-outlined text-lg text-text-muted">chevron_right</span>
            </button>
          </div>

          {/* Today */}
          <button
            onClick={() => {
              const today = new Date()
              setFocusDate(today)
              router.push(buildUrl({ month: format(today, 'yyyy-MM') }))
            }}
            className="text-xs font-semibold text-text-main border border-line rounded-lg px-3 py-1.5 hover:bg-wash transition-colors shrink-0"
          >
            {t('today')}
          </button>

          {/* View selector */}
          <div className="flex shrink-0 rounded-lg border border-line overflow-hidden">
            {(['month', 'week', 'day'] as ViewMode[]).map((v) => (
              <button
                key={v}
                onClick={() => { setView(v); clearSelection() }}
                className={`px-3 py-1.5 text-xs font-semibold transition-colors
                  ${view === v ? 'bg-primary text-background' : 'text-text-main hover:bg-wash'}`}
              >
                {{ month: t('viewMonth'), week: t('viewWeek'), day: t('viewDay') }[v]}
              </button>
            ))}
          </div>

          <div className="flex-1" />

          {/* Property filter */}
          {properties.length > 1 && (
            <select
              value={propertyIdFilter}
              onChange={handlePropertyChange}
              className="w-full sm:w-auto min-w-0 max-w-full text-xs font-medium border border-line rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/30 bg-surface"
            >
              <option value="">{t('allProperties')}</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          )}

          {/* Room filter */}
          {rooms.length > 0 && (
            <select
              value={roomIdFilter}
              onChange={handleRoomChange}
              className="w-full sm:w-auto min-w-0 max-w-full text-xs font-medium border border-line rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-primary/30 bg-surface"
            >
              <option value="">{t('allRooms')}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          )}

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-xs text-text-muted">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />{t('legendConfirmed')}
            </span>
            <span className="flex items-center gap-1.5 text-xs text-text-muted">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />{t('legendPending')}
            </span>
            <span className="flex items-center gap-1.5 text-xs text-text-muted">
              <span className="w-2.5 h-2.5 rounded-sm bg-red-300" />{t('legendCancelled')}
            </span>
            <span className="flex items-center gap-1.5 text-xs text-text-muted">
              <span className="w-2.5 h-2.5 rounded-sm bg-wash-strong" />{t('legendBlocked')}
            </span>
            {(rangeStart ?? selecting) && (
              <span className="flex items-center gap-1.5 text-xs text-primary font-semibold">
                <span className="w-2.5 h-2.5 rounded-sm bg-primary/40" />{t('legendSelected')}
              </span>
            )}
          </div>
        </div>

        {/* Empty state */}
        {properties.length === 0 ? (
          <div className="bg-surface rounded-2xl border border-line p-8 sm:p-16 text-center min-w-0">
            <span className="material-symbols-outlined text-4xl text-text-muted">calendar_today</span>
            <p className="text-text-muted mt-2 font-medium">{t('empty')}</p>
          </div>
        ) : (
          <>
            {view === 'month' && (
              <MonthGrid
                monthDate={focusDate}
                bookings={bookings}
                blockedDates={blockedDates}
                onBookingClick={setSelectedBooking}
                onDayClick={handleDayClick}
                onDayHover={handleDayHover}
                onGridLeave={handleGridLeave}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                rangeHover={rangeHover}
                selecting={selecting}
                roomSelected={!!roomIdFilter}
              />
            )}
            {view === 'week' && (
              <WeekGrid
                weekStart={startOfWeek(focusDate, { weekStartsOn: 1 })}
                bookings={bookings}
                blockedDates={blockedDates}
                onBookingClick={setSelectedBooking}
                onDayClick={handleDayClick}
                onDayHover={handleDayHover}
                onGridLeave={handleGridLeave}
                rangeStart={rangeStart}
                rangeEnd={rangeEnd}
                rangeHover={rangeHover}
                selecting={selecting}
                roomSelected={!!roomIdFilter}
              />
            )}
            {view === 'day' && (
              <DayView
                day={focusDate}
                bookings={bookings}
                blockedDates={blockedDates}
                onBookingClick={setSelectedBooking}
                onDayClick={handleDayClick}
                roomSelected={!!roomIdFilter}
              />
            )}
          </>
        )}

        {/* Legend for selection state */}
        {!rangeStart && !selecting && (
          <p className="text-xs text-text-muted text-center pb-2">
            {t('selectionHintBottom')}
          </p>
        )}
      </div>

      {/* Booking detail modal */}
      {selectedBooking && (
        <BookingModal booking={selectedBooking} onClose={() => setSelectedBooking(null)} />
      )}

      {/* Block range modal */}
      {blockRangeModal && (
        <BlockRangeModal
          start={blockRangeModal.start}
          end={blockRangeModal.end}
          properties={properties}
          rooms={rooms}
          propertyIdFilter={propertyIdFilter || (properties[0]?.id ?? '')}
          roomIdFilter={roomIdFilter}
          onClose={() => { setBlockRangeModal(null); clearSelection() }}
          onBlocked={() => {
            setBlockRangeModal(null)
            clearSelection()
            handleRefresh()
          }}
        />
      )}

      {/* Unblock modal */}
      {unblockModal && (
        <UnblockDayModal
          blocked={unblockModal}
          onClose={() => setUnblockModal(null)}
          onUnblocked={() => {
            setUnblockModal(null)
            handleRefresh()
          }}
        />
      )}
    </>
  )
}
