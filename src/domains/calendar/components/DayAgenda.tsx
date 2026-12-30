'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Lock, LogIn, LogOut, Moon, Plus, type LucideIcon } from 'lucide-react'
import type { CalendarBlockedDate, CalendarBooking } from '@/domains/calendar/types'
import { formatDay } from '@/domains/calendar/lib/calendarDays'
import { blockOrigin, dayAgenda, describeDay } from '@/domains/calendar/lib/calendarModel'
import { nightOccupancy, occupancyText, type OccupancyScope } from '@/domains/calendar/lib/occupancy'

// Clear of the fixed topbar and tab bar when scrolled into view
const scrollRoom =
  'scroll-mt-[calc(4rem+env(safe-area-inset-top,0px))] scroll-mb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:scroll-mb-4'

interface Props {
  day: string
  month: string
  bookings: CalendarBooking[]
  blockedDates: CalendarBlockedDate[]
  /** Property names by id, given only when the view mixes several properties */
  propertyNames: Record<string, string> | null
  scope: OccupancyScope
  onBooking: (booking: CalendarBooking) => void
  onUnblock: (block: CalendarBlockedDate) => void
  onBlock: () => void
}

export default function DayAgenda({
  day, month, bookings, blockedDates, propertyNames, scope, onBooking, onUnblock, onBlock,
}: Props) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const { arrivals, departures, staying, blocks, nextArrival } = dayAgenda(day, bookings, blockedDates)
  const occupancy = nightOccupancy(day, scope, bookings, blockedDates)
  const free = occupancy.state === 'free'
  // With nothing listed below, this line is the first thing a tap has to show
  const nothingListed = !arrivals.length && !departures.length && !staying.length && !blocks.length
  const short = (value: string) => formatDay(value, locale, { day: 'numeric', month: 'short' })
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' })
  const cancelled = bookings.filter(
    (b) => b.status === 'CANCELLED' && b.checkIn <= `${month}-31` && b.checkOut > `${month}-01`,
  )

  const row = (b: CalendarBooking) => (
    <li key={b.id} data-entry className={scrollRoom}>
      <button
        type="button"
        data-booking={b.id}
        onClick={() => onBooking(b)}
        className={`flex min-h-14 w-full min-w-0 items-center justify-between gap-3 rounded-xl border bg-surface px-3 py-2 text-left active:bg-wash ${
          b.status === 'PENDING' ? 'border-dashed border-primary' : 'border-line'
        }`}
      >
        <span className="min-w-0">
          <span className={`block text-sm font-medium break-words ${b.status === 'CANCELLED' ? 'line-through' : ''}`}>
            {b.guestName}
          </span>
          <span className="line-clamp-2 text-xs text-text-muted break-words">
            {[`${short(b.checkIn)} – ${short(b.checkOut)}`, b.roomName, propertyNames?.[b.propertyId]]
              .filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="shrink-0 text-right text-xs">
          <span className="block">{t(`status.${b.status.toLowerCase()}`)}</span>
          <span className="block text-text-muted">{money.format(b.totalPrice)}</span>
        </span>
      </button>
    </li>
  )

  const section = (title: string, Icon: LucideIcon, items: CalendarBooking[]) =>
    items.length > 0 && (
      <div>
        <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-body! text-text-muted">
          <Icon size={14} aria-hidden="true" />{title}
        </h4>
        <ul className="space-y-1.5">{items.map(row)}</ul>
      </div>
    )

  return (
    <section id="day-agenda" aria-labelledby="agenda-day" className="min-w-0 space-y-2 lg:space-y-3">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h3 id="agenda-day" className="min-w-0 font-display text-lg leading-tight first-letter:uppercase">
          {formatDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' })}
        </h3>
        <button
          type="button"
          onClick={onBlock}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-medium text-background transition-[scale] duration-150 active:scale-[0.97] motion-reduce:active:scale-100"
        >
          <Plus size={16} aria-hidden="true" />
          {t('blockDates')}
        </button>
      </div>
      <p role="status" className="sr-only">
        {describeDay(day, bookings, blockedDates, scope, t, locale)}
      </p>

      <p
        data-state={occupancy.state}
        data-entry={nothingListed || undefined}
        className={`text-sm text-text-muted break-words ${scrollRoom}`}
      >
        {occupancyText(occupancy, t)}
        {free && nextArrival && ` ${t('agenda.nextArrival', { name: nextArrival.guestName, date: short(nextArrival.checkIn) })}`}
      </p>
      {section(t('agenda.arrivals'), LogIn, arrivals)}
      {section(t('agenda.departures'), LogOut, departures)}
      {section(t('agenda.staying'), Moon, staying)}

      {blocks.length > 0 && (
        <div>
          <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-body! text-text-muted">
            <Lock size={14} aria-hidden="true" />{t('agenda.blocked')}
          </h4>
          <ul className="space-y-1.5">
            {blocks.map((block) => (
              <li
                key={`${block.type}-${block.id}`}
                data-entry
                className={`${scrollRoom} flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line-strong bg-wash px-3 py-1.5`}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words">
                    {block.roomName ?? propertyNames?.[block.propertyId] ?? t('wholeProperty')}
                  </span>
                  <span className="block text-xs text-text-muted break-words">
                    {[block.roomName && propertyNames?.[block.propertyId], blockOrigin(block.reason, t)]
                      .filter(Boolean).join(' · ')}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onUnblock(block)}
                  className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-medium text-primary active:bg-wash"
                >
                  {t('unlock')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {cancelled.length > 0 && (
        <details className="text-text-muted">
          <summary className="flex min-h-11 cursor-pointer items-center text-xs">
            {t('agenda.cancelled', { count: cancelled.length })}
          </summary>
          <ul className="space-y-1.5">{cancelled.map(row)}</ul>
        </details>
      )}
    </section>
  )
}
