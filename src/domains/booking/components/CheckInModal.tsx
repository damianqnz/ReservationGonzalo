'use client'

import { useState } from 'react'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import { useLocale, useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import { errorMessage } from '@/shared/lib/feedback'
import { patchReservation } from '@/domains/booking/lib/reservationsApi'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(isoStr: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(isoStr))
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  booking:   BookingRow
  isOpen:    boolean
  onClose:   () => void
  onConfirm: (bookingId: string) => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CheckInModal({ booking, isOpen, onClose, onConfirm }: Props) {
  const t = useTranslations('Dashboard.booking')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const [confirmed,     setConfirmed]     = useState(false)
  const [isSubmitting,  setIsSubmitting]  = useState(false)
  const [emailStatus,   setEmailStatus]   = useState<'idle' | 'loading' | 'success' | 'error'>('idle')

  if (!isOpen) return null

  const p        = booking.property
  const unitName = booking.room?.name ?? p.title
  const phone    = booking.guestPhone?.replace(/\D/g, '') ?? ''

  function buildWhatsAppMessage(): string {
    const lines: string[] = [
      t('checkIn.wa.greeting', { name: booking.guestName }),
      t('checkIn.wa.welcome', { property: p.title }),
      '',
      t('checkIn.wa.accessHeader'),
      p.accessCode         ? t('checkIn.wa.code', { code: p.accessCode }) : '',
      p.wifiName           ? t('checkIn.wa.wifi', { wifi: `${p.wifiName}${p.wifiPassword ? ` / ${p.wifiPassword}` : ''}` }) : '',
      p.floor              ? t('checkIn.wa.floor', { floor: p.floor }) : '',
      p.accessInstructions ? `\n${p.accessInstructions}` : '',
      '',
      p.contactPhone       ? t('checkIn.wa.contact', { phone: p.contactPhone }) : '',
      '',
      t('checkIn.wa.bye'),
    ]
    return lines.filter((l) => l !== '').join('\n').trim()
  }

  const whatsAppMsg = buildWhatsAppMessage()

  async function handleConfirmCheckIn() {
    if (!confirmed) return
    setIsSubmitting(true)
    try {
      await patchReservation(booking.id, { action: 'checkin' }, tCommon('error'))
      onConfirm(booking.id)
      onClose()
    } catch (err) {
      sileo.error({
        title:       t('checkIn.confirmError'),
        description: errorMessage(err, tCommon('error')),
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleSendEmail() {
    setEmailStatus('loading')
    try {
      const res = await fetch('/api/emails/checkin', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ bookingId: booking.id }),
      })
      setEmailStatus(res.ok ? 'success' : 'error')
    } catch {
      setEmailStatus('error')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Overlay */}
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />

      {/* Modal */}
      <div className="relative bg-surface rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="p-6 border-b border-line">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-text-main">
                {t('checkIn.title', { name: booking.guestName })}
              </h2>
              <p className="text-sm text-text-muted mt-1">
                {fmtDate(booking.checkIn, locale)} → {fmtDate(booking.checkOut, locale)} · {unitName}
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label={tCommon('close')}
              className="p-1.5 hover:bg-wash rounded-lg text-text-muted"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Section 1 — Confirmar entrada */}
          <div>
            <h3 className="text-sm font-bold text-text-main mb-3">
              {t('checkIn.confirmTitle')}
            </h3>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-primary cursor-pointer"
              />
              <span className="text-sm text-text-main">
                {t('checkIn.confirmLabel')}
              </span>
            </label>
          </div>

          {/* Section 2 — Dados de acesso */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-text-main">{t('checkIn.accessTitle')}</h3>
              <a
                href={`/dashboard/properties/${p.id}/edit#access`}
                className="text-xs text-primary hover:underline font-medium"
              >
                {t('checkIn.editAccess')}
              </a>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <AccessRow icon="key" label={t('checkIn.keyBox')} value={p.accessCode} emptyLabel={t('checkIn.notConfigured')} />
              <AccessRow
                icon="wifi"
                label={t('checkIn.wifi')}
                value={p.wifiName ? `${p.wifiName}${p.wifiPassword ? ` / ${p.wifiPassword}` : ''}` : null}
                emptyLabel={t('checkIn.notConfigured')}
              />
              <AccessRow icon="home" label={t('checkIn.location')} value={p.floor} emptyLabel={t('checkIn.notConfigured')} />
              <AccessRow icon="info" label={t('checkIn.instructions')} value={p.accessInstructions} multiline emptyLabel={t('checkIn.notConfigured')} />
              <AccessRow icon="call" label={t('checkIn.contact')} value={p.contactPhone} emptyLabel={t('checkIn.notConfigured')} />
            </div>
          </div>

          {/* Section 3 — Notificar hóspede */}
          <div>
            <h3 className="text-sm font-bold text-text-main mb-3">{t('checkIn.notifyTitle')}</h3>
            <div className="flex gap-3">
              {/* WhatsApp */}
              {phone ? (
                <a
                  href={`https://wa.me/${phone}?text=${encodeURIComponent(whatsAppMsg)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 rounded-lg text-sm font-semibold hover:bg-emerald-500/15 transition-all"
                >
                  <span className="material-symbols-outlined text-lg">smartphone</span>
                  WhatsApp
                </a>
              ) : (
                <div className="flex-1 relative group">
                  <button
                    disabled
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 border border-line bg-wash text-text-muted rounded-lg text-sm font-semibold cursor-not-allowed"
                  >
                    <span className="material-symbols-outlined text-lg">smartphone</span>
                    WhatsApp
                  </button>
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 bg-surface text-text-main text-xs rounded whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                    {t('checkIn.phoneUnavailable')}
                  </div>
                </div>
              )}

              {/* Email */}
              <button
                onClick={handleSendEmail}
                disabled={emailStatus === 'loading' || emailStatus === 'success'}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 border border-line bg-wash text-text-main rounded-lg text-sm font-semibold hover:bg-wash transition-all disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-lg">mail</span>
                {emailStatus === 'loading' ? t('checkIn.sending') : 'Email'}
              </button>
            </div>

            {/* Email feedback */}
            {emailStatus === 'success' && (
              <p className="mt-2 text-sm text-emerald-400 flex items-center gap-1">
                <span className="material-symbols-outlined text-base">check_circle</span>
                {t('checkIn.emailSent', { email: booking.guestEmail })}
              </p>
            )}
            {emailStatus === 'error' && (
              <p className="mt-2 text-sm text-red-400 flex items-center gap-1">
                <span className="material-symbols-outlined text-base">error</span>
                {t('checkIn.emailError')}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-6 border-t border-line flex items-center justify-between gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-text-main hover:bg-wash rounded-lg transition-all"
          >
            {tCommon('cancel')}
          </button>
          <button
            onClick={handleConfirmCheckIn}
            disabled={!confirmed || isSubmitting}
            className="flex items-center gap-2 px-5 py-2 bg-primary text-background text-sm font-bold rounded-lg hover:bg-primary/90 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isSubmitting ? t('checkIn.confirming') : t('checkIn.confirmButton')}
            <span className="material-symbols-outlined text-base">arrow_forward</span>
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── AccessRow sub-component ──────────────────────────────────────────────────

function AccessRow({
  icon,
  label,
  value,
  multiline = false,
  emptyLabel,
}: {
  icon:      string
  label:     string
  value:     string | null | undefined
  multiline?: boolean
  emptyLabel: string
}) {
  return (
    <div className="flex items-start gap-3 p-3 bg-wash rounded-lg">
      <span className="material-symbols-outlined text-text-muted text-lg mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{label}</p>
        {value ? (
          <p className={`text-sm text-text-main mt-0.5 font-medium ${multiline ? 'whitespace-pre-wrap' : ''}`}>
            {value}
          </p>
        ) : (
          <p className="text-sm text-text-muted mt-0.5 italic">{emptyLabel}</p>
        )}
      </div>
    </div>
  )
}
