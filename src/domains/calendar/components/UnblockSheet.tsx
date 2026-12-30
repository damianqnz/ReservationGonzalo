'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { LockOpen } from 'lucide-react'
import { sileo } from 'sileo'
import type { CalendarBlockedDate } from '@/domains/calendar/types'
import { formatDay } from '@/domains/calendar/lib/calendarDays'
import { blockOrigin } from '@/domains/calendar/lib/calendarModel'
import CalendarSheet, { primaryButton, secondaryButton } from './CalendarSheet'

export default function UnblockSheet({
  block,
  onClose,
  onUnblocked,
}: {
  block: CalendarBlockedDate
  onClose: () => void
  onUnblocked: () => void
}) {
  const t = useTranslations('Dashboard.calendar')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const date = formatDay(block.date, locale, { weekday: 'long', day: 'numeric', month: 'long' })

  async function unblock() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/calendar/block/${block.id}?type=${block.type}`, { method: 'DELETE' })
      if (!res.ok) {
        setError(t('unblockModal.errorFallback'))
        return
      }
      sileo.success({ title: t('unblockModal.unlockedTitle'), description: t('unblockModal.unlockedDesc') })
      onUnblocked()
    } catch {
      setError(t('unblockModal.errorFallback'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <CalendarSheet title={t('unblockModal.title')} description={date} onClose={onClose}>
      <p className="mt-3 rounded-xl bg-wash px-4 py-3 text-sm break-words">
        {block.roomName ? `${block.roomName} · ` : ''}{blockOrigin(block.reason, t)}
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={onClose} className={secondaryButton}>{tCommon('cancel')}</button>
        <button type="button" onClick={unblock} disabled={loading} className={primaryButton}>
          <LockOpen size={16} aria-hidden="true" />
          {loading ? t('unblockModal.unblocking') : t('unblockModal.unlockButton')}
        </button>
      </div>
    </CalendarSheet>
  )
}
