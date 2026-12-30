'use client'

import { useEffect } from 'react'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import { useLocale, useTranslations } from 'next-intl'
import { resolveGuestBreakdown } from '@/domains/booking/lib/guestBreakdown'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import { AccessDelivery, ConfirmationDelivery } from '@/domains/booking/components/AccessDelivery'

// ─── Constants ────────────────────────────────────────────────────────────────

const COUNTRY_FLAGS: Record<string, string> = {
  PT: '🇵🇹', ES: '🇪🇸', FR: '🇫🇷', DE: '🇩🇪', GB: '🇬🇧',
  IT: '🇮🇹', BR: '🇧🇷', NL: '🇳🇱', BE: '🇧🇪', US: '🇺🇸',
  CH: '🇨🇭', AT: '🇦🇹', PL: '🇵🇱', SE: '🇸🇪', NO: '🇳🇴',
  DK: '🇩🇰', FI: '🇫🇮', IE: '🇮🇪', CA: '🇨🇦', AU: '🇦🇺',
}

const PAYMENT_STATUS_CONFIG: Record<string, { key: 'unpaid' | 'partial' | 'paid' | 'refunded'; cls: string }> = {
  UNPAID:   { key: 'unpaid',   cls: 'bg-red-500/10 text-red-400'          },
  PARTIAL:  { key: 'partial',  cls: 'bg-amber-500/10 text-amber-400'      },
  PAID:     { key: 'paid',     cls: 'bg-emerald-500/10 text-emerald-400'  },
  REFUNDED: { key: 'refunded', cls: 'bg-wash text-text-main'     },
}

const SOURCE_CONFIG: Record<string, { key: 'direct' | 'airbnb' | 'booking' | 'manual'; cls: string }> = {
  DIRECT:  { key: 'direct',  cls: 'bg-emerald-500/10 text-emerald-400' },
  AIRBNB:  { key: 'airbnb',  cls: 'bg-orange-500/10 text-orange-400'  },
  BOOKING: { key: 'booking', cls: 'bg-blue-500/10 text-blue-400'      },
  MANUAL:  { key: 'manual',  cls: 'bg-wash text-text-muted'   },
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
    : { label: b.paymentStatus, cls: 'bg-wash text-text-main' }
  const sourceCfgRaw = SOURCE_CONFIG[b.source]
  const sourceCfg = sourceCfgRaw
    ? { label: t(`detail.sources.${sourceCfgRaw.key}`), cls: sourceCfgRaw.cls }
    : { label: b.source, cls: 'bg-wash text-text-main' }

  const guests = resolveGuestBreakdown({
    adults: b.adults,
    children: b.children,
    guestCount: b.guestCount,
  })

  const unitType = b.room ? b.room.type : b.property.type
  const unitLabel = ROOM_TYPE_KEY[unitType]
    ? t(`detail.roomTypes.${ROOM_TYPE_KEY[unitType]}`)
    : (b.room ? unitType : t('detail.fullProperty'))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-[480px] max-h-[90vh] overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('detail.labelReservation')}</p>
            <h2 className="text-lg font-extrabold text-text-main tracking-tight font-mono">
              #{b.confirmationCode}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label={tCommon('close')}
            className="p-2 rounded-lg text-text-muted hover:text-text-main hover:bg-wash transition-colors"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-6">

          <ConfirmationDelivery key={`confirmation-${b.id}`} booking={b} />

          {/* ── Acesso ── */}
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted mb-2">{t('access.title')}</p>
            <AccessDelivery key={b.id} booking={b} />
          </div>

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
            <Row label={t('detail.adults')} value={String(guests.adults)} />
            <Row label={t('detail.children')} value={String(guests.children)} />
          </Section>

          {/* ── Unidade ── */}
          <Section title={t('detail.unit')}>
            <Row label={t('detail.property')} value={b.property.title} />
            {b.room && <Row label={t('detail.type')} value={b.room.name} />}
            <div className="flex items-start gap-3 py-1.5">
              <span className="text-xs text-text-muted font-medium w-28 shrink-0 pt-0.5">{t('detail.category')}</span>
              <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-wash text-text-main`}>
                {unitLabel}
              </span>
            </div>
          </Section>

          {/* ── Pagamento ── */}
          <Section title={t('detail.payment')}>
            <Row label={t('detail.total')} value={fmtCurrency(getFinalPrice(b), locale)} bold />
            <div className="flex items-start gap-3 py-1.5">
              <span className="text-xs text-text-muted font-medium w-28 shrink-0 pt-0.5">{t('detail.status')}</span>
              <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${paymentCfg.cls}`}>
                {paymentCfg.label}
              </span>
            </div>
            <div className="flex items-start gap-3 py-1.5">
              <span className="text-xs text-text-muted font-medium w-28 shrink-0 pt-0.5">{t('detail.channel')}</span>
              <span className={`inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full ${sourceCfg.cls}`}>
                {sourceCfg.label}
              </span>
            </div>
            <Row label={t('detail.coupon')} value={b.couponCode ?? t('detail.notAvailable')} />
          </Section>

          {/* ── Mensagem ── */}
          {b.guestMessage && (
            <Section title={t('detail.guestMessage')}>
              <p className="text-sm text-text-main italic leading-relaxed">
                &ldquo;{b.guestMessage}&rdquo;
              </p>
            </Section>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-line flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2 bg-primary text-background text-sm font-bold rounded-lg hover:opacity-90 transition-opacity"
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
      <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted mb-2">{title}</p>
      <div className="bg-wash rounded-xl px-4 py-1 divide-y divide-line">
        {children}
      </div>
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className="flex items-start gap-3 py-1.5">
      <span className="text-xs text-text-muted font-medium w-28 shrink-0 pt-0.5">{label}</span>
      <span className={`text-sm text-text-main break-all ${bold ? 'font-bold' : ''}`}>{value}</span>
    </div>
  )
}
