'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type TouchEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Clock, Lock } from 'lucide-react'
import type { CalendarBlockedDate, CalendarBooking } from '@/domains/calendar/types'
import { addDays, addMonths, formatDay, monthGrid } from '@/domains/calendar/lib/calendarDays'
import {
  dayAgenda, blockOrigin, hiddenOn, stayItems, swipeStep, weekSegments, type StayItem,
} from '@/domains/calendar/lib/calendarModel'

// Static class names so Tailwind generates them; index = grid line or lane
const COL_START = ['', 'col-start-1', 'col-start-2', 'col-start-3', 'col-start-4', 'col-start-5', 'col-start-6', 'col-start-7', 'col-start-8', 'col-start-9', 'col-start-10', 'col-start-11', 'col-start-12', 'col-start-13', 'col-start-14']
const COL_END = ['', '', 'col-end-2', 'col-end-3', 'col-end-4', 'col-end-5', 'col-end-6', 'col-end-7', 'col-end-8', 'col-end-9', 'col-end-10', 'col-end-11', 'col-end-12', 'col-end-13', 'col-end-14', 'col-end-15']
const LANE = ['row-start-1 flex', 'row-start-2 flex', 'row-start-3 hidden lg:flex']
const KIND: Record<StayItem['kind'], string> = {
  confirmed: 'border-primary bg-primary text-background',
  pending: 'border-dashed border-primary bg-surface text-text-main',
  blocked: 'border-line-strong bg-surface bg-[repeating-linear-gradient(135deg,var(--color-wash-strong)_0_3px,transparent_3px_7px)] text-text-main',
}

export default function MonthGrid({
  month, today, selected, bookings, blockedDates, roomSelected, busy, onSelect, onMonth,
}: {
  month: string
  today: string
  selected: string
  bookings: CalendarBooking[]
  blockedDates: CalendarBlockedDate[]
  roomSelected: boolean
  busy: boolean
  onSelect: (day: string) => void
  onMonth: (step: -1 | 1) => void
}) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const days = monthGrid(month)
  const items = stayItems(bookings, blockedDates, t)
  const [cursorDay, setCursorDay] = useState('')
  const cursor = cursorDay.startsWith(month) ? cursorDay : selected
  const grid = useRef<HTMLDivElement>(null)
  const focusNext = useRef('')
  const touch = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    // The day may only exist once the next month arrives
    const target = grid.current?.querySelector<HTMLElement>(`[data-day="${focusNext.current}"]`)
    if (!target) return
    target.focus()
    focusNext.current = ''
  }, [cursor, month])

  function onKeyDown(event: KeyboardEvent) {
    const weekday = days.indexOf(cursor) % 7
    const steps: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
    }
    let next: string
    if (event.key in steps) next = addDays(cursor, steps[event.key])
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      next = `${addMonths(month, event.key === 'PageUp' ? -1 : 1)}-${cursor.slice(8) > '28' ? '28' : cursor.slice(8)}`
    } else return
    event.preventDefault()
    focusNext.current = next
    setCursorDay(next)
    if (!next.startsWith(month)) onSelect(next)
  }

  function onTouchEnd(event: TouchEvent) {
    const start = touch.current
    touch.current = null
    if (!start) return
    const end = event.changedTouches[0]
    const step = swipeStep(end.clientX - start.x, end.clientY - start.y)
    if (step) onMonth(step)
  }

  /** What the bars show, in words. */
  function describe(day: string) {
    const { arrivals, departures, staying, blocks } = dayAgenda(day, bookings, blockedDates)
    const parts = [
      formatDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
      ...arrivals.map((b) => t('day.arrival', { name: b.guestName })),
      ...departures.map((b) => t('day.departure', { name: b.guestName })),
      ...staying.map((b) => t('day.staying', { name: b.guestName })),
      ...blocks.map((b) =>
        t('day.blocked', { name: [b.roomName, blockOrigin(b.reason, t)].filter(Boolean).join(' · ') })),
    ]
    if (!arrivals.length && !staying.length && !blocks.some((b) => roomSelected || b.type === 'property')) {
      parts.push(t('day.free'))
    }
    return parts.join(', ')
  }

  return (
    <div
      ref={grid}
      role="grid"
      aria-label={formatDay(`${month}-01`, locale, { month: 'long', year: 'numeric' })}
      aria-busy={busy}
      onKeyDown={onKeyDown}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
      onTouchEnd={onTouchEnd}
      className={`-mx-4 min-w-0 overflow-hidden border-y border-line bg-surface transition-opacity duration-200 [touch-action:pan-y_pinch-zoom] sm:mx-0 sm:rounded-2xl sm:border-x ${busy ? 'opacity-60' : ''}`}
    >
      <div role="row" className="grid grid-cols-7">
        {days.slice(0, 7).map((day) => (
          <div key={day} role="columnheader" className="min-w-0 truncate py-2 text-center text-[11px] uppercase text-text-muted">
            {formatDay(day, locale, { weekday: 'short' }).replace('.', '')}
          </div>
        ))}
      </div>
      {[0, 7, 14, 21, 28, 35].map((offset) => {
        const week = days.slice(offset, offset + 7)
        const segments = weekSegments(items, week[0])
        return (
          <div key={week[0]} role="row" className="relative grid grid-cols-7 border-t border-line">
            {week.map((day, index) => {
              const outside = !day.startsWith(month)
              const isSelected = day === selected
              const phoneHidden = hiddenOn(segments, index, 2)
              const wideHidden = hiddenOn(segments, index, 3)
              return (
                <div key={day} role="gridcell" aria-selected={isSelected} className="min-w-0">
                  <button
                    type="button"
                    data-day={day}
                    tabIndex={day === cursor ? 0 : -1}
                    aria-label={describe(day)}
                    aria-current={day === today ? 'date' : undefined}
                    onClick={() => { setCursorDay(day); onSelect(day) }}
                    className={`flex h-[68px] w-full items-start justify-center gap-0.5 pt-1 lg:h-24 lg:justify-start lg:px-1.5 ${
                      isSelected ? 'bg-wash-strong' : 'active:bg-wash [@media(hover:hover)]:hover:bg-wash'
                    } focus-visible:-outline-offset-2`}
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${
                        isSelected ? 'bg-text-main font-medium text-background'
                        : day === today ? 'border border-primary text-primary'
                        : outside ? 'text-text-muted' : 'text-text-main'
                      }`}
                    >
                      {Number(day.slice(8))}
                    </span>
                    {phoneHidden > 0 && <span className="text-[10px] leading-6 text-text-muted lg:hidden">+{phoneHidden}</span>}
                    {wideHidden > 0 && <span className="hidden text-[10px] leading-6 text-text-muted lg:inline">+{wideHidden}</span>}
                  </button>
                </div>
              )
            })}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-1 grid grid-cols-14 grid-rows-[repeat(2,1rem)] gap-y-0.5 lg:grid-rows-[repeat(3,1.25rem)]"
            >
              {segments.filter((s) => s.lane < LANE.length).map((s) => (
                <span
                  key={s.key}
                  data-kind={s.kind}
                  className={`${COL_START[s.colStart]} ${COL_END[s.colEnd]} ${LANE[s.lane]} min-w-0 items-center gap-0.5 overflow-hidden border px-1 text-[10px] font-medium leading-tight lg:text-xs ${KIND[s.kind]} ${
                    s.continuesBefore ? 'border-l-0' : 'ml-px rounded-l-full'
                  } ${s.continuesAfter ? 'border-r-0' : 'mr-px rounded-r-full'}`}
                >
                  {s.kind === 'blocked' && <Lock size={10} className="shrink-0" />}
                  {s.kind === 'pending' && <Clock size={10} className="shrink-0" />}
                  <span className="truncate">{s.label}</span>
                </span>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
