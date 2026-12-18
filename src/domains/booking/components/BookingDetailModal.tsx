'use client'

import { useEffect } from 'react'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import { useLocale, useTranslations } from 'next-intl'

// ─── Constants ────────────────────────────────────────────────────────────────

const COUNTRY_FLAGS: Record<string, string> = {
  PT: '🇵🇹', ES: '🇪🇸', FR: '🇫🇷', DE: '🇩🇪', GB: '🇬🇧',
  IT: '🇮🇹', BR: '🇧🇷', NL: '🇳🇱', BE: '🇧🇪', US: '🇺🇸',
  CH: '🇨🇭', AT: '🇦🇹', PL: '🇵🇱', SE: '🇸🇪', NO: '🇳🇴',
  DK: '🇩🇰', FI: '🇫🇮', IE: '🇮🇪', CA: '🇨🇦', AU: '🇦🇺',
}

const PAYMENT_STATUS_CONFIG: Record<string, { key: 'unpaid' | 'partial' | 'paid' | 'refunded'; cls: string }> = {
  UNPAID:   { key: 'unpaid',   cls: 'bg-red-50 text-red-700'          },
  PARTIAL:  { key: 'partial',  cls: 'bg-amber-50 text-amber-700'      },
  PAID:     { key: 'paid',     cls: 'bg-emerald-50 text-emerald-700'  },
  REFUNDED: { key: 'refunded', cls: 'bg-slate-100 text-slate-600'     },
}

const SOURCE_CONFIG: Record<string, { key: 'direct' | 'airbnb' | 'booking' | 'manual'; cls: string }> = {
  DIRECT:  { key: 'direct',  cls: 'bg-emerald-50 text-emerald-700' },
  AIRBNB:  { key: 'airbnb',  cls: 'bg-orange-50 text-orange-700'  },
  BOOKING: { key: 'booking', cls: 'bg-blue-50 text-blue-700'      },
  MANUAL:  { key: 'manual',  cls: 'bg-slate-100 text-slate-500'   },
}

const ROOM_TYPE_KEY: Record<string, 'entirePlace' | 'double' | 'single' | 'twin' | 'suite' | 'juniorSuite' | 'family' | 'studio'> = {
  ENTIRE_PLACE: 'entirePlace',
  DOUBLE:       'double',
  SINGLE:       'single',
  TWIN:         'twin',
  SUITE:        'suite',
  JUNIOR_SUITE: 'juniorSuite',
  FAMILY:       'family',
  STUDIO:       'studio',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(isoStr: string, locale: string): string {
  const d = new Date(isoStr)
  return d.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function fmtTime(isoStr: string, locale: string): string {
  const d = new Date(isoStr)
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
}

function fmtCurrency(amount: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(amount)
}

function countryName(code: string, fallback: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? fallback
  } catch {
    return fallback
  }
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  booking: BookingRow
  isOpen:  boolean
  onClose: () => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function BookingDetailModal({ booking: b, isOpen, onClose }: Props) {
  const t = useTranslations('Dashboard.booking')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const countryCode   = b.guestCountry?.toUpperCase() ?? ''
  const countryLabel  = countryCode
    ? `${COUNTRY_FLAGS[countryCode] ?? '🌍'} ${countryName(countryCode, b.guestCountry ?? countryCode, locale)}`
    : null

  const paymentCfgRaw = PAYMENT_STATUS_CONFIG[b.paymentStatus]
  const paymentCfg = paymentCfgRaw
    ? { label: t(`detail.paymentStatus.${paymentCfgRaw.key}`), cls: paymentCfgRaw.cls }
    : { label: b.paymentStatus, cls: 'bg-slate-100 text-slate-600' }
  const sourceCfgRaw = SOURCE_CONFIG[b.source]
  const sourceCfg = sourceCfgRaw
    ? { label: t(`detail.sources.${sourceCfgRaw.key}`), cls: sourceCfgRaw.cls }
    : { label: b.source, cls: 'bg-slate-100 text-slate-600' }

  const unitType = b.room ? b.room.type : b.property.type
  const unitLabel = ROOM_TYPE_KEY[unitType]
    ? t(`detail.roomTypes.${ROOM_TYPE_KEY[unitType]}`)
    : (b.room ? unitType : t('detail.fullProperty'))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[480px] max-h-[90vh] overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t('detail.labelReservation')}</p>
            <h2 className="text-lg font-extrabold text-[#1a1a2e] tracking-tight font-mono">
              #{b.confirmationCode}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-6">

          {/* ── Hóspede ── */}
          <Section title={t('detail.guest')}>
            <Row label={t('detail.name')}     value={b.guestName} />
            <Row label={t('detail.email')}    value={b.guestEmail} />
            <Row label={t('detail.phone')} value={b.guestPhone ?? t('detail.notAvailable')} />
            <Row label={t('detail.country')}     value={countryLabel ?? t('detail.notAvailable')} />
          </Section>

          {/* ── Estadia ── */}
          <Section title={t('detail.stay')}>
            <Row label={t('detail.checkIn')}  value={t('detail.atTime', { date: fmtDate(b.checkIn, locale), time: fmtTime(b.checkIn, locale) })} />
            <Row label={t('detail.checkOut')} value={t('detail.atTime', { date: fmtDate(b.checkOut, locale), time: fmtTime(b.checkOut, locale) })} />
            <Row label={t('detail.nights')}    value={String(b.nights)} />
            <Row label={t('detail.guests')} value={t('detail.pax', { count: b.guestCount })} />
          </Section>

          {/* ── Unidade ── */}
          <Section title={t('detail.unit')}>
            <Row label={t('detail.property')} value={b.property.title} />
            {b.room && <Row label={t('detail.type')} value={b.room.name} />}
            <div className="flex items-start gap-3 py-1.5">
              <span className="text-xs text-slate-400 font-medium w-28 shrink-0 pt-0.5">{t('detail.category')}</span>
              <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600`}>
                {unitLabel}
              </span>
            </div>
          </Section>

          {/* ── Pagamento ── */}
          <Section title={t('detail.payment')}>
            <Row label={t('detail.total')} value={fmtCurrency(b.totalPrice, locale)} bold />
            <div className="flex items-start gap-3 py-1.5">
              <span className="text-xs text-slate-400 font-medium w-28 shrink-0 pt-0.5">{t('detail.status')}</span>
              <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${paymentCfg.cls}`}>
                {paymentCfg.label}
              </span>
            </div>
            <div className="flex items-start gap-3 py-1.5">
              <span className="text-xs text-slate-400 font-medium w-28 shrink-0 pt-0.5">{t('detail.channel')}</span>
              <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${sourceCfg.cls}`}>
                {sourceCfg.label}
              </span>
            </div>
            <Row label={t('detail.coupon')} value={b.couponCode ?? t('detail.notAvailable')} />
          </Section>

          {/* ── Mensagem ── */}
          {b.guestMessage && (
            <Section title={t('detail.guestMessage')}>
              <p className="text-sm text-slate-600 italic leading-relaxed">
                &ldquo;{b.guestMessage}&rdquo;
              </p>
            </Section>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2 bg-[#1a1a2e] text-white text-sm font-bold rounded-lg hover:opacity-90 transition-opacity"
          >
            {tCommon('close')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">{title}</p>
      <div className="bg-slate-50 rounded-xl px-4 py-1 divide-y divide-slate-100">
        {children}
      </div>
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-start gap-3 py-1.5">
      <span className="text-xs text-slate-400 font-medium w-28 shrink-0 pt-0.5">{label}</span>
      <span className={`text-sm text-[#1a1a2e] break-all ${bold ? 'font-bold' : ''}`}>{value}</span>
    </div>
  )
}
