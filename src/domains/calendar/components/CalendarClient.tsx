'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { CalendarBlockedDate, CalendarBooking, CalendarProperty, CalendarRoom } from '@/domains/calendar/types'
import { addMonths, formatDay, monthGrid } from '@/domains/calendar/lib/calendarDays'
import MonthGrid from './MonthGrid'
import DayAgenda from './DayAgenda'
import BlockDatesSheet from './BlockDatesSheet'
import UnblockSheet from './UnblockSheet'
import BookingSheet from './BookingSheet'
import SelectField from './SelectField'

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
const filter = 'min-w-0 max-w-full flex-1 sm:max-w-64'

export default function CalendarClient({
  initialMonth: month, today, properties, rooms, bookings, blockedDates, propertyIdFilter, roomIdFilter,
}: Props) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const router = useRouter()
  const [busy, startTransition] = useTransition()
  const [picked, setPicked] = useState('')
  // The month last asked for: quick taps add up before the first one arrives
  const [asked, setAsked] = useState(month)
  const latest = busy ? asked : month
  const [blocking, setBlocking] = useState(false)
  const [unblocking, setUnblocking] = useState<CalendarBlockedDate | null>(null)
  const [booking, setBooking] = useState<CalendarBooking | null>(null)

  const selected = picked.startsWith(month) ? picked : today.startsWith(month) ? today : `${month}-01`
  const filterProperty = propertyIdFilter || (properties.length === 1 ? properties[0].id : '')
  const filterRooms = rooms.filter(
    (r) => r.propertyId === filterProperty && (r.status === 'ACTIVE' || r.id === roomIdFilter),
  )
  const scope = {
    properties: propertyIdFilter ? properties.filter((p) => p.id === propertyIdFilter) : properties,
    rooms,
    roomId: roomIdFilter,
  }
  const propertyNames =
    !propertyIdFilter && properties.length > 1
      ? Object.fromEntries(properties.map((p) => [p.id, p.title]))
      : null
  const grid = monthGrid(month)
  const showRoomFilter = filterRooms.length > 1 || !!roomIdFilter
  // A tapped day brings its agenda into view, once that day's month is on screen
  const reveal = useRef('')
  const [taps, setTaps] = useState(0)

  useEffect(() => {
    if (busy || !reveal.current || reveal.current !== selected) return
    reveal.current = ''
    document.querySelector('#day-agenda [data-entry]')?.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }, [taps, selected, busy])

  function go(nextMonth: string, propertyId = propertyIdFilter, roomId = roomIdFilter) {
    const query = new URLSearchParams({ month: nextMonth })
    if (propertyId) query.set('propertyId', propertyId)
    if (roomId) query.set('roomId', roomId)
    setAsked(nextMonth)
    startTransition(() => router.push(`/dashboard/calendar?${query}`, { scroll: false }))
  }

  function select(day: string) {
    setPicked(day)
    if (!day.startsWith(month)) go(day.slice(0, 7))
  }

  function tap(day: string) {
    reveal.current = day
    setTaps((count) => count + 1)
    select(day)
  }

  function refresh() {
    setAsked(month)
    startTransition(() => router.refresh())
  }

  const header = (
    <header className="min-w-0 space-y-2">
      <div className="flex min-w-0 items-center gap-1">
        <h2 className="min-w-0 flex-1 font-display text-xl leading-[1.1] text-text-main first-letter:uppercase sm:text-2xl" aria-live="polite">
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
        <button type="button" onClick={() => go(addMonths(latest, -1))} aria-label={t('previousMonth')} className={iconButton}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => go(addMonths(latest, 1))} aria-label={t('nextMonth')} className={iconButton}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>
      {(properties.length > 1 || showRoomFilter) && (
        <div className="flex min-w-0 gap-2">
          {properties.length > 1 && (
            <SelectField
              value={propertyIdFilter}
              onChange={(e) => go(latest, e.target.value, '')}
              aria-label={t('blockModal.propertyLabel')}
              wrapperClassName={filter}
            >
              <option value="">{t('allProperties')}</option>
              {properties.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </SelectField>
          )}
          {showRoomFilter && (
            <SelectField
              value={roomIdFilter}
              onChange={(e) => go(latest, propertyIdFilter, e.target.value)}
              aria-label={t('blockModal.roomLabel')}
              wrapperClassName={filter}
            >
              <option value="">{t('allRooms')}</option>
              {filterRooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </SelectField>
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
    <div className="flex min-w-0 flex-col gap-2 lg:grid lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-6 lg:gap-y-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      {header}
      <MonthGrid
        month={month}
        today={today}
        selected={selected}
        bookings={bookings}
        blockedDates={blockedDates}
        scope={scope}
        busy={busy}
        onSelect={select}
        onTap={tap}
        onMonth={(step) => go(addMonths(latest, step))}
      />
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <DayAgenda
          day={selected}
          month={month}
          bookings={bookings}
          blockedDates={blockedDates}
          propertyNames={propertyNames}
          scope={scope}
          onBooking={setBooking}
          onUnblock={setUnblocking}
          onBlock={() => setBlocking(true)}
        />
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
          loadedDays={[grid[0], grid[grid.length - 1]]}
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
