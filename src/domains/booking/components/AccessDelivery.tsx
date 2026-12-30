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
import { requestAccessEmail, requestResend } from '@/domains/booking/lib/accessApi'
import type { AccessSummary, GuestEmailKind } from '@/domains/booking/lib/accessStatus'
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

export function AccessBadge({ access, onOpen }: { access: AccessSummary; onOpen?: () => void }) {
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
  if (access.otherFailures.length || access.confirmation?.failure) rows.push([AlertTriangle, 'text-red-300', t('badge.emailFailed')])
  if (!rows.length) return null

  const lines = rows.map(([Icon, tone, label]) => (
    <span key={label} className={`mt-1 flex items-center gap-1 text-xs font-medium ${tone}`}>
      <Icon size={12} aria-hidden className="shrink-0" />
      {label}
    </span>
  ))
  return onOpen ? (
    <button type="button" onClick={onOpen} className="block text-left">
      {lines}
    </button>
  ) : (
    <>{lines}</>
  )
}

// ─── Shared pieces ───────────────────────────────────────────────────────────

function FailureBox({ title, reason }: { title: string; reason: SendFailureReason }) {
  const t = useTranslations('Dashboard.booking.access')
  return (
    <div className="space-y-1 rounded-lg border border-red-500/30 bg-red-500/10 p-3">
      <Line Icon={AlertTriangle} tone="text-red-300">{title}</Line>
      <p className="text-sm text-text-muted">{t(`reasons.${reason}`)}</p>
    </div>
  )
}

/** Sends one of the other guest emails again; `onDone` receives the failure, or null on success. */
function useResend(
  booking: BookingRow,
  onDone: (reason: SendFailureReason | null, sentAt: string, kind: GuestEmailKind) => void,
) {
  const t = useTranslations('Dashboard.booking.access')
  const router = useRouter()
  const [busy, setBusy] = useState<GuestEmailKind | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  async function resend(kind: GuestEmailKind) {
    setBusy(kind)
    setNotice(null)
    const result = await requestResend(booking.id, kind)
    setBusy(null)
    if (result.ok) {
      onDone(null, result.sentAt, kind)
      setNotice({ ok: true, text: t('sentOk', { email: booking.guestEmail }) })
      router.refresh()
    } else if (result.code === 'SEND_FAILED') {
      onDone((result.reason ?? 'UNKNOWN') as SendFailureReason, new Date().toISOString(), kind)
      router.refresh()
    } else {
      setNotice({ ok: false, text: t(`refusals.${result.code as 'UNEXPECTED'}`) })
    }
  }

  const status = (
    <p aria-live="polite" className={`text-sm empty:hidden ${notice?.ok ? 'text-emerald-400' : 'text-red-300'}`}>
      {notice?.text}
    </p>
  )
  return { busy, resend, status }
}

function SendIcon({ busy }: { busy: boolean }) {
  return busy ? (
    <Loader2 size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />
  ) : (
    <Mail size={16} aria-hidden />
  )
}

// ─── Confirmation email and booking link ─────────────────────────────────────

export function ConfirmationDelivery({ booking }: { booking: BookingRow }) {
  const t = useTranslations('Dashboard.booking.access')
  const locale = useLocale()
  const [confirmation, setConfirmation] = useState(booking.access.confirmation)
  const { busy, resend, status } = useResend(booking, (reason, at) =>
    setConfirmation((current) =>
      reason
        ? { sent: current?.sent ?? null, failure: { at, reason }, sending: false }
        : { sent: { at, trigger: 'MANUAL' }, failure: null, sending: false },
    ),
  )

  // Only the click asks the server for the signed link: it is never part of this page
  const share = booking.access.shareLink && Boolean(booking.guestPhone?.replace(/\D/g, ''))
  const retryable = confirmation !== null && booking.access.shareLink && !confirmation.sending
  if (!confirmation && !share) return null

  return (
    <div>
      <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-text-muted">
        {t(confirmation ? 'confirmation.title' : 'confirmation.linkTitle')}
      </p>
      <div className="space-y-3">
        {confirmation?.sent && (
          <Line Icon={CheckCircle2} tone="text-emerald-400">
            {t(confirmation.sent.trigger === 'MANUAL' ? 'confirmation.sentManual' : 'confirmation.sentAuto', {
              when: moment(confirmation.sent.at, locale),
            })}
          </Line>
        )}
        {confirmation?.sending && <Line Icon={Loader2} tone="text-text-muted">{t('sending')}</Line>}
        {confirmation?.failure && (
          <FailureBox
            title={t('confirmation.failed', { when: moment(confirmation.failure.at, locale) })}
            reason={confirmation.failure.reason}
          />
        )}
        {(retryable || share) && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {retryable && (
              <button
                type="button"
                onClick={() => resend('BOOKING_CONFIRMATION')}
                disabled={busy !== null}
                className={`${actionClass} ${
                  confirmation.failure ? 'bg-primary text-background' : 'border border-line-strong text-text-main'
                }`}
              >
                <SendIcon busy={busy !== null} />
                {busy ? t('sending') : confirmation.failure ? t('retry') : t('resend')}
              </button>
            )}
            {share && (
              <a
                href={`/api/emails/whatsapp?bookingId=${encodeURIComponent(booking.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`${actionClass} border border-line-strong text-text-main`}
              >
                <MessageCircle size={16} aria-hidden />
                {t('confirmation.shareLink')}
              </a>
            )}
          </div>
        )}
        {status}
      </div>
    </div>
  )
}

// ─── Access details, reminder and review ─────────────────────────────────────

export function AccessDelivery({ booking }: { booking: BookingRow }) {
  const t = useTranslations('Dashboard.booking.access')
  const tWa = useTranslations('Dashboard.booking.checkIn.wa')
  const locale = useLocale()
  const router = useRouter()
  const [access, setAccess] = useState(booking.access)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState<'email' | 'whatsapp' | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [otherFailures, setOtherFailures] = useState(access.otherFailures)
  const other = useResend(booking, (reason, at, kind) =>
    setOtherFailures((current) =>
      current.flatMap((f) => (f.kind !== kind ? [f] : reason ? [{ ...f, reason, at }] : [])),
    ),
  )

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

  const whatsAppUrl = `https://wa.me/${phone}?text=${encodeURIComponent(whatsAppText())}`

  async function send(confirmUnpaid: boolean) {
    if (access.unpaid && !confirmUnpaid) {
      setConfirming('email')
      return
    }
    setConfirming(null)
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
      setConfirming('email')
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
        <FailureBox title={t('failed', { when: moment(access.failure.at, locale) })} reason={access.failure.reason} />
      )}

      {otherFailures.map((failure) => {
        const reminder = failure.kind === 'CHECK_IN_REMINDER'
        return (
          <div key={failure.kind} className="space-y-2">
            <FailureBox
              title={t(reminder ? 'reminderFailed' : 'reviewFailed', { when: moment(failure.at, locale) })}
              reason={failure.reason}
            />
            {failure.resendable && (
              <button
                type="button"
                onClick={() => other.resend(failure.kind)}
                disabled={other.busy !== null}
                className={`${actionClass} w-full border border-line-strong text-text-main`}
              >
                <SendIcon busy={other.busy === failure.kind} />
                {t(reminder ? 'retryReminder' : 'retryReview')}
              </button>
            )}
          </div>
        )
      })}
      {other.status}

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
          <p className="text-sm text-text-muted">{t(confirming === 'whatsapp' ? 'confirmWhatsAppBody' : 'confirmBody')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirming(null)} className={`${actionClass} border border-line text-text-main`}>
              {t('confirmNo')}
            </button>
            {confirming === 'whatsapp' ? (
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                // Closed after the click: removing the link during it would cancel the navigation
                onClick={() => setTimeout(() => setConfirming(null))}
                className={`${actionClass} bg-primary text-background`}
              >
                {t('confirmYes')}
              </a>
            ) : (
              <button type="button" onClick={() => send(true)} className={`${actionClass} bg-primary text-background`}>
                {t('confirmYes')}
              </button>
            )}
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
            <SendIcon busy={busy} />
            {busy ? t('sending') : access.failure ? t('retry') : access.sent ? t('resend') : t('send')}
          </button>
          {phone && access.unpaid ? (
            <button
              type="button"
              onClick={() => setConfirming('whatsapp')}
              className={`${actionClass} border border-line-strong text-text-main`}
            >
              <MessageCircle size={16} aria-hidden />
              WhatsApp
            </button>
          ) : phone ? (
            <a
              href={whatsAppUrl}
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
