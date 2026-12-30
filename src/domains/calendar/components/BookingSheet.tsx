'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Euro, House, Mail, Phone, Users } from 'lucide-react'
import type { CalendarBooking } from '@/domains/calendar/types'
import { formatDay } from '@/domains/calendar/lib/calendarDays'
import CalendarSheet from './CalendarSheet'

export default function BookingSheet({ booking, onClose }: { booking: CalendarBooking; onClose: () => void }) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const long = (day: string) => formatDay(day, locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const rows = [
    { icon: Mail, text: booking.guestEmail },
    ...(booking.guestPhone ? [{ icon: Phone, text: booking.guestPhone }] : []),
    { icon: Users, text: `${t('guests', { count: booking.guestCount })} · ${t('nights', { count: booking.nights })}` },
    { icon: Euro, text: new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(booking.totalPrice) },
    { icon: House, text: booking.roomName ? `${booking.propertyTitle} · ${booking.roomName}` : booking.propertyTitle },
  ]

  return (
    <CalendarSheet
      title={booking.guestName}
      description={`${booking.confirmationCode} · ${t(`status.${booking.status.toLowerCase()}`)}`}
      onClose={onClose}
    >
      <dl className="mt-3 grid grid-cols-2 gap-2 [&>*]:min-w-0">
        {(['checkIn', 'checkOut'] as const).map((key) => (
          <div key={key} className="rounded-xl bg-wash p-3">
            <dt className="text-xs text-text-muted">{t(`modal.${key}`)}</dt>
            <dd className="text-sm font-medium break-words">{long(booking[key])}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 space-y-2 text-sm">
        {rows.map(({ icon: Icon, text }) => (
          <li key={text} className="flex min-w-0 items-center gap-2">
            <Icon size={16} aria-hidden="true" className="shrink-0 text-text-muted" />
            <span className="min-w-0 break-all">{text}</span>
          </li>
        ))}
      </ul>
    </CalendarSheet>
  )
}
