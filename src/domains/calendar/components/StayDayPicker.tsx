'use client'

import { format } from 'date-fns'
import { DayPicker, labelDayButton, type Locale } from 'react-day-picker'
import { isUnavailableDay, nextStayRange } from '@/domains/calendar/lib/stayRange'

interface Props {
  /** Nights that cannot be booked, as YYYY-MM-DD */
  blocked: string[]
  from: Date | null
  to: Date | null
  onChange: (from: Date | null, to: Date | null) => void
  locale: Locale
  unavailableLabel: string
}

const toDay = (date: Date | null | undefined) => (date ? format(date, 'yyyy-MM-dd') : undefined)
const toDate = (day: string | undefined) => (day ? new Date(`${day}T00:00:00`) : null)

export default function StayDayPicker({ blocked, from, to, onChange, locale, unavailableLabel }: Props) {
  const nights = new Set(blocked)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const unavailable = (date: Date) =>
    date >= today && isUnavailableDay(nights, toDay(date)!, toDay(from), toDay(to))

  return (
    <div className="rdp-custom rdp-stay">
      <DayPicker
        mode="range"
        selected={{ from: from ?? undefined, to: to ?? undefined }}
        onSelect={(range, day) => {
          const next = nextStayRange(
            nights,
            { from: toDay(range?.from), to: toDay(range?.to) },
            toDay(day)!,
            { from: toDay(from), to: toDay(to) },
          )
          onChange(toDate(next.from), toDate(next.to))
        }}
        disabled={[{ before: today }, unavailable]}
        modifiers={{ unavailable }}
        modifiersClassNames={{ unavailable: '[&>button]:line-through [&>button]:decoration-2' }}
        labels={{
          labelDayButton: (date, modifiers, options, dateLib) => {
            const label = labelDayButton(date, modifiers, options, dateLib)
            return modifiers.unavailable ? `${label}, ${unavailableLabel}` : label
          },
        }}
        locale={locale}
        showOutsideDays={false}
      />
    </div>
  )
}
