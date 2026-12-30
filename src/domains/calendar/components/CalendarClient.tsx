'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { CalendarBlockedDate, CalendarBooking, CalendarProperty, CalendarRoom } from '@/domains/calendar/types'
import { addMonths, formatDay, monthGrid } from '@/domains/calendar/lib/calendarDays'
import MonthGrid from './MonthGrid'
import DayAgenda from './DayAgenda'
import BlockDatesSheet from './BlockDatesSheet'
import UnblockSheet from './UnblockSheet'
import BookingSheet from './BookingSheet'
import { primaryButton } from './CalendarSheet'

interface Props {
  initialMonth: string
  /** Today in the property time zone, YYYY-MM-DD */
  today: string
  properties: CalendarProperty[]
  rooms: CalendarRoom[]
  bookings: CalendarBooking[]
  blockedDates: CalendarBlockedDate[]
  propertyIdFilter: string
  roomIdFilter: string
}

const iconButton = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted active:bg-wash'
const filter = 'h-11 min-w-0 max-w-full flex-1 rounded-xl border border-line bg-surface px-3 text-sm text-text-main sm:max-w-64'

export default function CalendarClient({
  initialMonth: month, today, properties, rooms, bookings, blockedDates, propertyIdFilter, roomIdFilter,
}: Props) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const router = useRouter()
  const [busy, startTransition] = useTransition()
  const [picked, setPicked] = useState('')
  const [blocking, setBlocking] = useState(false)
  const [unblocking, setUnblocking] = useState<CalendarBlockedDate | null>(null)
  const [booking, setBooking] = useState<CalendarBooking | null>(null)

  const selected = picked.startsWith(month) ? picked : today.startsWith(month) ? today : `${month}-01`
  const filterProperty = propertyIdFilter || (properties.length === 1 ? properties[0].id : '')
  const filterRooms = rooms.filter((r) => r.propertyId === filterProperty)
  const propertyNames =
    !propertyIdFilter && properties.length > 1
      ? Object.fromEntries(properties.map((p) => [p.id, p.title]))
      : null
  const grid = monthGrid(month)

  function go(nextMonth: string, propertyId = propertyIdFilter, roomId = roomIdFilter) {
    const query = new URLSearchParams({ month: nextMonth })
    if (propertyId) query.set('propertyId', propertyId)
    if (roomId) query.set('roomId', roomId)
    startTransition(() => router.push(`/dashboard/calendar?${query}`, { scroll: false }))
  }

  function select(day: string) {
    setPicked(day)
    if (!day.startsWith(month)) go(day.slice(0, 7))
  }

  const refresh = () => startTransition(() => router.refresh())

  const header = (
    <header className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-center gap-1">
        <h2 className="min-w-0 flex-1 truncate font-display text-2xl text-text-main first-letter:uppercase" aria-live="polite">
          {formatDay(`${month}-01`, locale, { month: 'long', year: 'numeric' })}
        </h2>
        {!today.startsWith(month) && (
          <button
            type="button"
            onClick={() => { setPicked(today); go(today.slice(0, 7)) }}
            className="min-h-11 shrink-0 rounded-xl border border-line px-3 text-sm text-text-main active:bg-wash"
          >
            {t('today')}
          </button>
        )}
        <button type="button" onClick={() => go(addMonths(month, -1))} aria-label={t('previousMonth')} className={iconButton}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => go(addMonths(month, 1))} aria-label={t('nextMonth')} className={iconButton}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>
      {(properties.length > 1 || filterRooms.length > 0) && (
        <div className="flex min-w-0 gap-2">
          {properties.length > 1 && (
            <select
              value={propertyIdFilter}
              onChange={(e) => go(month, e.target.value, '')}
              aria-label={t('blockModal.propertyLabel')}
              className={filter}
            >
              <option value="">{t('allProperties')}</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          )}
          {filterRooms.length > 0 && (
            <select
              value={roomIdFilter}
              onChange={(e) => go(month, propertyIdFilter, e.target.value)}
              aria-label={t('blockModal.roomLabel')}
              className={filter}
            >
              <option value="">{t('allRooms')}</option>
              {filterRooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          )}
        </div>
      )}
    </header>
  )

  if (properties.length === 0) {
    return (
      <div className="space-y-4">
        {header}
        <p className="text-sm text-text-muted">{t('empty')}</p>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
      {header}
      <MonthGrid
        month={month}
        today={today}
        selected={selected}
        bookings={bookings}
        blockedDates={blockedDates}
        roomSelected={!!roomIdFilter}
        busy={busy}
        onSelect={select}
        onMonth={(step) => go(addMonths(month, step))}
      />
      <DayAgenda
        day={selected}
        month={month}
        bookings={bookings}
        blockedDates={blockedDates}
        propertyNames={propertyNames}
        roomSelected={!!roomIdFilter}
        onBooking={setBooking}
        onUnblock={setUnblocking}
      />
      {/* Stays above the tab bar on phones; sits over the agenda column from lg up */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-20 -mx-4 -mb-4 flex bg-background px-4 py-3 sm:-mx-6 sm:px-6 lg:static lg:col-start-2 lg:row-start-1 lg:m-0 lg:p-0">
        <button type="button" onClick={() => setBlocking(true)} className={primaryButton}>
          <Plus size={18} aria-hidden="true" />
          {t('blockDates')}
        </button>
      </div>

      {blocking && (
        <BlockDatesSheet
          day={selected}
          properties={properties}
          rooms={rooms}
          bookings={bookings}
          blockedDates={blockedDates}
          propertyIdFilter={propertyIdFilter}
          roomIdFilter={roomIdFilter}
          loadedDays={[grid[0], grid[41]]}
          onClose={() => setBlocking(false)}
          onBlocked={() => { setBlocking(false); refresh() }}
        />
      )}
      {unblocking && (
        <UnblockSheet
          block={unblocking}
          onClose={() => setUnblocking(null)}
          onUnblocked={() => { setUnblocking(null); refresh() }}
        />
      )}
      {booking && <BookingSheet booking={booking} onClose={() => setBooking(null)} />}
    </div>
  )
}
