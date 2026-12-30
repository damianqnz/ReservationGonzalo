import { KeyRound, Phone, Clock } from 'lucide-react'
import type { AccessRelease } from '@/domains/booking/lib/accessRelease'
import type { GuestAccessDetails } from '@/domains/booking/types'
import { CopyButton } from './CopyButton'
import { card, pressable } from './styles'

type Translate = (key: string, values?: Record<string, string>) => string

interface AccessCardProps {
  t: Translate
  release: AccessRelease
  access: GuestAccessDetails | null
  /** `releaseAt` already formatted for the guest, in Lisbon time */
  when: string | null
}

export function AccessCard({ t, release, access, when }: AccessCardProps) {
  return (
    <section className={card} aria-labelledby="get-in">
      <h2 id="get-in" className="mb-4 flex items-center gap-2 font-display text-lg">
        <KeyRound size={18} className="text-primary" aria-hidden />
        {t('getIn')}
      </h2>
      {release.released ? <Details t={t} access={access} /> : <Waiting t={t} release={release} when={when} />}
    </section>
  )
}

function Waiting({ t, release, when }: { t: Translate; release: AccessRelease; when: string | null }) {
  const reason = release.released ? null : release.reason
  return (
    <p className="flex items-start gap-3 text-sm leading-relaxed">
      <Clock size={18} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
      <span>
        {reason === 'SCHEDULED' && when
          ? t('accessScheduled', { when })
          : t(reason === 'HOST_SENDS' ? 'accessHostSends' : 'accessAfterPayment')}
      </span>
    </p>
  )
}

function Details({ t, access }: { t: Translate; access: GuestAccessDetails | null }) {
  const secrets = [
    { label: t('doorCode'), value: access?.accessCode, big: true },
    { label: t('wifiName'), value: access?.wifiName },
    { label: t('wifiPassword'), value: access?.wifiPassword },
  ]
  if (!access || !Object.values(access).some(Boolean)) {
    return <p className="text-sm leading-relaxed">{t('accessMissing')}</p>
  }

  return (
    <div className="space-y-4">
      {secrets.map(
        ({ label, value, big }) =>
          value && (
            <div key={label} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-wider text-text-muted">{label}</p>
                <p className={`select-all break-all font-medium tabular-nums ${big ? 'text-3xl tracking-widest' : 'text-base'}`}>
                  {value}
                </p>
              </div>
              <CopyButton kind="secret" value={value} label={t('copyValue', { label })} copiedLabel={t('copied')} />
            </div>
          ),
      )}
      {access.floor && <Field label={t('floor')} value={access.floor} />}
      {access.accessInstructions && <Field label={t('instructions')} value={access.accessInstructions} />}
      {access.contactPhone && (
        <a
          href={`tel:${access.contactPhone.replace(/[^+\d]/g, '')}`}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl border border-line-strong text-sm font-medium ${pressable}`}
        >
          <Phone size={16} aria-hidden />
          {t('contactPhone')} · {access.contactPhone}
        </a>
      )}
    </div>
  )
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-text-muted">{label}</p>
      <p className="whitespace-pre-line break-words text-sm leading-relaxed">{value}</p>
    </div>
  )
}
