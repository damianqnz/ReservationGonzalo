'use client'

import { useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Lock, TriangleAlert } from 'lucide-react'
import { sileo } from 'sileo'
import type { CalendarBlockedDate, CalendarBooking, CalendarProperty, CalendarRoom } from '@/domains/calendar/types'
import { BLOCK_REASON_CODES, encodeBlockReason, type BlockReasonCode } from '@/domains/calendar/lib/blockReasons'
import { diffDays, formatDay } from '@/domains/calendar/lib/calendarDays'
import { findConflicts } from '@/domains/calendar/lib/calendarModel'
import CalendarSheet, { primaryButton, secondaryButton } from './CalendarSheet'
import SelectField from './SelectField'

const field =
  'block h-11 w-full min-w-0 max-w-full rounded-xl border border-line bg-surface px-3 py-2 text-base text-text-main [color-scheme:dark]'
const label = 'mb-1 block text-xs font-medium text-text-muted'

export default function BlockDatesSheet({
  day, properties, rooms, bookings, blockedDates, propertyIdFilter, roomIdFilter, loadedDays, onClose, onBlocked,
}: {
  day: string
  properties: CalendarProperty[]
  rooms: CalendarRoom[]
  bookings: CalendarBooking[]
  blockedDates: CalendarBlockedDate[]
  propertyIdFilter: string
  roomIdFilter: string
  /** First and last day whose bookings and blocks are loaded */
  loadedDays: [string, string]
  onClose: () => void
  onBlocked: () => void
}) {
  const t = useTranslations('Dashboard.calendar')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const [start, setStart] = useState(day)
  const [end, setEnd] = useState(day)
  const [propertyId, setPropertyId] = useState(
    propertyIdFilter || rooms.find((r) => r.id === roomIdFilter)?.propertyId || properties[0]?.id || '',
  )
  const [pickedRoom, setRoomId] = useState(roomIdFilter)
  const [reason, setReason] = useState<BlockReasonCode>('owner_use')
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const valid = !!start && !!end && end >= start
  const propertyRooms = rooms.filter((r) => r.propertyId === propertyId && r.status === 'ACTIVE')
  const roomId = propertyRooms.some((r) => r.id === pickedRoom) ? pickedRoom : ''
  const conflicts = valid
    ? findConflicts({ from: start, to: end, propertyId, roomId }, bookings, blockedDates, rooms)
    : { bookings: [], blockedDays: [] }
  const hasConflicts = conflicts.bookings.length > 0 || conflicts.blockedDays.length > 0
  const partlyChecked =
    valid &&
    (start < loadedDays[0] || end > loadedDays[1] ||
      (!!propertyIdFilter && propertyId !== propertyIdFilter) ||
      (!!roomIdFilter && roomId !== roomIdFilter))
  const short = (value: string) => formatDay(value, locale, { day: 'numeric', month: 'short' })

  // A toast as well: the form may have been closed while the request was pending
  function fail(message: string) {
    setError(message)
    sileo.error({ title: t('blockModal.blockErrorFallback'), description: message })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || loading) return
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/calendar/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          startDate: start,
          endDate: end,
          reason: encodeBlockReason(reason, notes),
          roomId: roomId || undefined,
        }),
      })
      const json = (await res.json()) as { data: { count: number } | null; error: string | null }
      if (!res.ok) {
        fail(typeof json.error === 'string' ? json.error : t('blockModal.blockErrorFallback'))
        return
      }
      sileo.success({
        title: t('blockModal.blockedTitle'),
        description: t('blockModal.blockedDesc', { count: json.data?.count ?? 0 }),
      })
      onBlocked()
    } catch {
      fail(t('blockModal.networkError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <CalendarSheet
      title={t('blockModal.title')}
      description={valid ? t('nights', { count: diffDays(start, end) + 1 }) : undefined}
      onClose={onClose}
    >
      <form onSubmit={submit} className="mt-3 space-y-3">
        <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 [&>*]:min-w-0">
          <label>
            <span className={label}>{t('blockModal.startLabel')}</span>
            <input
              type="date" name="start" required value={start} className={field}
              onChange={(e) => {
                setStart(e.target.value)
                if (e.target.value > end) setEnd(e.target.value)
              }}
            />
          </label>
          <label>
            <span className={label}>{t('blockModal.endLabel')}</span>
            <input
              type="date" name="end" required min={start} value={end} className={field}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </div>
        {!valid && <p role="alert" className="text-sm text-red-400">{t('blockModal.invalidDatesDesc')}</p>}

        {properties.length > 1 && (
          <label className="block">
            <span className={label}>{t('blockModal.propertyLabel')}</span>
            <SelectField
              name="property" value={propertyId}
              onChange={(e) => { setPropertyId(e.target.value); setRoomId('') }}
            >
              {properties.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </SelectField>
          </label>
        )}
        {propertyRooms.length > 0 && (
          <label className="block">
            <span className={label}>{t('blockModal.roomLabel')}</span>
            <SelectField name="room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">{t('blockModal.allRooms')}</option>
              {propertyRooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </SelectField>
          </label>
        )}
        <label className="block">
          <span className={label}>{t('blockModal.reasonLabel')}</span>
          <SelectField
            name="reason" value={reason}
            onChange={(e) => setReason(e.target.value as BlockReasonCode)}
          >
            {BLOCK_REASON_CODES.map((code) => <option key={code} value={code}>{t(`reasons.${code}`)}</option>)}
          </SelectField>
        </label>
        {reason === 'other' && (
          <label className="block">
            <span className={label}>{t('blockModal.notesLabel')}</span>
            <textarea
              name="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder={t('blockModal.notesPlaceholder')}
              className={`${field} h-auto resize-none py-2`}
            />
          </label>
        )}

        {hasConflicts && (
          <div role="status" className="flex gap-2 rounded-xl border border-primary bg-primary/10 p-3 text-sm">
            <TriangleAlert size={18} aria-hidden="true" className="shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="font-medium">{t('blockModal.conflictTitle')}</p>
              <ul className="mt-1 space-y-0.5 text-text-muted">
                {conflicts.bookings.map((b) => (
                  <li key={b.id} className="break-words">
                    {b.guestName}{b.roomName ? ` · ${b.roomName}` : ''}, {short(b.checkIn)} – {short(b.checkOut)}
                  </li>
                ))}
                {conflicts.blockedDays.length > 0 && (
                  <li>{t('blockModal.alreadyBlocked', { count: conflicts.blockedDays.length })}</li>
                )}
              </ul>
            </div>
          </div>
        )}
        {partlyChecked && <p className="text-xs text-text-muted">{t('blockModal.partialCheck')}</p>}
        {error && <p role="alert" className="text-sm text-red-400 break-words">{error}</p>}

        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" onClick={onClose} className={secondaryButton}>{tCommon('cancel')}</button>
          <button type="submit" disabled={!valid || loading} className={primaryButton}>
            <Lock size={16} aria-hidden="true" />
            {loading ? t('blockModal.blocking') : t('blockModal.blockButton')}
          </button>
        </div>
      </form>
    </CalendarSheet>
  )
}
