'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Hand,
  Loader2,
  Mail,
  MessageCircle,
  type LucideIcon,
} from 'lucide-react'
import { TIME_ZONE } from '@/i18n/config'
import { requestAccessEmail } from '@/domains/booking/lib/accessApi'
import type { AccessSummary } from '@/domains/booking/lib/accessStatus'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import type { SendFailureReason } from '@/domains/notification/lib/sendFailure'

function moment(iso: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  }).format(new Date(iso))
}

const actionClass =
  'flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transform-none'

function Line({ Icon, tone, children }: { Icon: LucideIcon; tone: string; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-text-main">
      <Icon size={16} aria-hidden className={`mt-0.5 shrink-0 ${tone}`} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  )
}

// ─── Compact state for the reservations list ─────────────────────────────────

export function AccessBadge({ access }: { access: AccessSummary }) {
  const t = useTranslations('Dashboard.booking.access')
  const locale = useLocale()

  let badge: [LucideIcon, string, string] | null = null
  if (access.refusal) badge = null
  else if (access.missing.length && !access.sent) badge = [AlertTriangle, 'text-amber-300', t('badge.missing')]
  else if (access.failure) badge = [AlertTriangle, 'text-red-300', t('badge.failed')]
  else if (access.sending) badge = [Loader2, 'text-text-muted', t('badge.sending')]
  else if (access.sent) {
    badge = [CheckCircle2, 'text-emerald-400', t('badge.sent', { when: moment(access.sent.at, locale) })]
  } else if (access.scheduledFor) {
    badge = [Clock, 'text-text-muted', t('badge.scheduled', { when: moment(access.scheduledFor, locale) })]
  } else if (access.hostSends) badge = [Hand, 'text-amber-300', t('badge.hostSends')]
  else if (access.unpaid) badge = [Clock, 'text-text-muted', t('badge.unpaid')]

  const rows = badge ? [badge] : []
  if (access.otherFailures.length) rows.push([AlertTriangle, 'text-red-300', t('badge.emailFailed')])
  if (!rows.length) return null

  return (
    <>
      {rows.map(([Icon, tone, label]) => (
        <span key={label} className={`mt-1 flex items-center gap-1 text-xs font-medium ${tone}`}>
          <Icon size={12} aria-hidden className="shrink-0" />
          {label}
        </span>
      ))}
    </>
  )
}

// ─── State and actions for one reservation ───────────────────────────────────

export function AccessDelivery({ booking }: { booking: BookingRow }) {
  const t = useTranslations('Dashboard.booking.access')
  const tWa = useTranslations('Dashboard.booking.checkIn.wa')
  const locale = useLocale()
  const router = useRouter()
  const [access, setAccess] = useState(booking.access)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const p = booking.property
  const phone = booking.guestPhone?.replace(/\D/g, '') ?? ''
  const blocked = access.refusal !== null || access.missing.length > 0

  function whatsAppText() {
    return [
      tWa('greeting', { name: booking.guestName }),
      tWa('welcome', { property: p.title }),
      tWa('accessHeader'),
      p.accessCode ? tWa('code', { code: p.accessCode }) : '',
      p.wifiName ? tWa('wifi', { wifi: `${p.wifiName}${p.wifiPassword ? ` / ${p.wifiPassword}` : ''}` }) : '',
      p.floor ? tWa('floor', { floor: p.floor }) : '',
      p.accessInstructions ?? '',
      p.contactPhone ? tWa('contact', { phone: p.contactPhone }) : '',
      tWa('bye'),
    ]
      .filter(Boolean)
      .join('\n')
  }

  async function send(confirmUnpaid: boolean) {
    if (access.unpaid && !confirmUnpaid) {
      setConfirming(true)
      return
    }
    setConfirming(false)
    setBusy(true)
    setNotice(null)
    const result = await requestAccessEmail(booking.id, confirmUnpaid)
    setBusy(false)
    if (result.ok) {
      setAccess({ ...access, sent: { at: result.sentAt, trigger: 'MANUAL' }, failure: null, sending: false, scheduledFor: null })
      setNotice({ ok: true, text: t('sentOk', { email: booking.guestEmail }) })
      router.refresh()
    } else if (result.code === 'SEND_FAILED') {
      const reason = (result.reason ?? 'UNKNOWN') as SendFailureReason
      setAccess({ ...access, failure: { at: new Date().toISOString(), reason }, sending: false })
      router.refresh()
    } else if (result.code === 'UNPAID_CONFIRM_REQUIRED') {
      setConfirming(true)
    } else {
      setNotice({ ok: false, text: t(`refusals.${result.code as 'UNEXPECTED'}`) })
    }
  }

  return (
    <div className="space-y-3">
      {access.refusal && <Line Icon={Ban} tone="text-text-muted">{t(`refusals.${access.refusal}`)}</Line>}

      {access.sent && (
        <Line Icon={CheckCircle2} tone="text-emerald-400">
          {t(access.sent.trigger === 'MANUAL' ? 'sentManual' : 'sentAuto', { when: moment(access.sent.at, locale) })}
        </Line>
      )}
      {access.sending && <Line Icon={Loader2} tone="text-text-muted">{t('sending')}</Line>}
      {access.scheduledFor && !access.missing.length && (
        <Line Icon={Clock} tone="text-text-muted">
          {t('scheduled', { when: moment(access.scheduledFor, locale) })}
        </Line>
      )}
      {access.hostSends && !access.sent && <Line Icon={Hand} tone="text-amber-300">{t('hostSends')}</Line>}
      {access.unpaid && !access.refusal && !access.sent && (
        <Line Icon={Clock} tone="text-amber-300">{t('unpaidNote')}</Line>
      )}

      {access.failure && !access.refusal && (
        <div className="space-y-1 rounded-lg border border-red-500/30 bg-red-500/10 p-3">
          <Line Icon={AlertTriangle} tone="text-red-300">
            {t('failed', { when: moment(access.failure.at, locale) })}
          </Line>
          <p className="text-sm text-text-muted">{t(`reasons.${access.failure.reason}`)}</p>
        </div>
      )}

      {access.otherFailures.map((failure) => (
        <div key={failure.kind} className="space-y-1">
          <Line Icon={AlertTriangle} tone="text-red-300">
            {t(failure.kind === 'CHECK_IN_REMINDER' ? 'reminderFailed' : 'reviewFailed', {
              when: moment(failure.at, locale),
            })}
          </Line>
          <p className="text-sm text-text-muted">{t(`reasons.${failure.reason}`)}</p>
        </div>
      ))}

      {access.missing.length > 0 && (
        <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
          <Line Icon={AlertTriangle} tone="text-amber-300">
            {access.missing.map((key) => t(`missing.${key}`)).join(' ')}
          </Line>
          <Link
            href={`/dashboard/properties/${p.id}/access`}
            className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
          >
            {t('addData')}
          </Link>
        </div>
      )}

      {!blocked && confirming && (
        <div role="alertdialog" aria-label={t('confirmTitle')} className="space-y-3 rounded-lg border border-line-strong p-3">
          <p className="text-sm font-medium text-text-main">{t('confirmTitle')}</p>
          <p className="text-sm text-text-muted">{t('confirmBody')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirming(false)} className={`${actionClass} border border-line text-text-main`}>
              {t('confirmNo')}
            </button>
            <button type="button" onClick={() => send(true)} className={`${actionClass} bg-primary text-background`}>
              {t('confirmYes')}
            </button>
          </div>
        </div>
      )}

      {!blocked && !confirming && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => send(false)}
            disabled={busy || access.sending}
            className={`${actionClass} bg-primary text-background`}
          >
            {busy ? <Loader2 size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Mail size={16} aria-hidden />}
            {busy ? t('sending') : access.failure ? t('retry') : access.sent ? t('resend') : t('send')}
          </button>
          {phone ? (
            <a
              href={`https://wa.me/${phone}?text=${encodeURIComponent(whatsAppText())}`}
              target="_blank"
              rel="noopener noreferrer"
              className={`${actionClass} border border-line-strong text-text-main`}
            >
              <MessageCircle size={16} aria-hidden />
              WhatsApp
            </a>
          ) : (
            <p className="flex min-h-11 items-center justify-center text-sm text-text-muted">{t('noPhone')}</p>
          )}
        </div>
      )}

      <p aria-live="polite" className={`text-sm ${notice?.ok ? 'text-emerald-400' : 'text-red-300'}`}>
        {notice?.text}
      </p>
    </div>
  )
}
