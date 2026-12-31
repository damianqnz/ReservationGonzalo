'use client'

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { FileText, Plug, X, Zap } from 'lucide-react'
import SettingsSaveBar from '@/app/dashboard/settings/SettingsSaveBar'
import { formatDateTime } from '@/domains/invoicing/lib/dashboard/format'
import { LIST_PATH } from '@/domains/invoicing/lib/dashboard/listParams'
import { fetchSettingsOptions, testConnection } from '@/domains/invoicing/lib/dashboard/settingsApi'
import {
  isExemptionCode,
  missingForAutoIssue,
  needsExemption,
  vatChoices,
  type SettingsDraft,
} from '@/domains/invoicing/lib/dashboard/settingsForm'
import { createSettingsStore, pendingPatch } from '@/domains/invoicing/lib/dashboard/settingsStore'
import type {
  InvoicingOwner,
  InvoicingSettingsSaved,
  InvoicingSettingsView,
} from '@/domains/invoicing/types/dashboard'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'

const FIELD =
  'min-h-11 w-full min-w-0 rounded-lg border border-line bg-background px-3 text-sm text-text-main [color-scheme:dark] disabled:opacity-60'
const BUTTON =
  'inline-flex min-h-11 items-center justify-center rounded-lg border border-line px-4 text-sm font-medium text-text-main hover:bg-wash disabled:opacity-50'

type Options =
  | { state: 'loading' | 'none' }
  | { state: 'ready'; data: InvoicingSettingsView['options'] }
  | { state: 'error'; messageKey: string }

function optionsFrom(result: Awaited<ReturnType<typeof fetchSettingsOptions>>): Options {
  if (!result.ok) return { state: 'error', messageKey: result.messageKey }
  const { error } = result.data.options
  return error
    ? { state: 'error', messageKey: `settings.refusals.${error}` }
    : { state: 'ready', data: result.data.options }
}

function Section({ icon: Icon, title, children }: { icon: typeof Plug; title: string; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
      <div className="border-b border-line bg-wash px-4 py-4 sm:px-8 sm:py-5">
        <h3 className="flex items-center gap-2 font-body font-medium text-text-main">
          <Icon size={18} aria-hidden className="text-primary" />
          {title}
        </h3>
      </div>
      <div className="space-y-5 p-4 text-sm text-text-main sm:p-8">{children}</div>
    </section>
  )
}

function Field({ id, label, help, children }: { id: string; label: string; help?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-text-muted">
        {label}
      </label>
      {children}
      {help && (
        <p id={`${id}-help`} className="mt-1.5 text-xs text-text-muted">
          {help}
        </p>
      )}
    </div>
  )
}

interface Props {
  initial: InvoicingSettingsSaved
  isAdmin: boolean
  owners: InvoicingOwner[]
  /** Invoices not issued yet */
  waiting: number
}

export default function InvoicingSettingsForm({ initial, isAdmin, owners, waiting }: Props) {
  const t = useTranslations('Dashboard.invoicing')
  const locale = useLocale()
  const router = useRouter()
  const { apiKeyConfigured } = initial

  const [store] = useState(() => createSettingsStore(initial.settings))
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState)
  const { saved, draft, busy, result } = state
  const [options, setOptions] = useState<Options>({ state: apiKeyConfigured ? 'loading' : 'none' })
  const [request, setRequest] = useState(0)
  const [testing, setTesting] = useState(false)
  const [check, setCheck] = useState<{ ok: boolean; messageKey: string } | null>(null)
  const [lastCheck, setLastCheck] = useState(
    initial.settings?.lastConnectionCheckAt
      ? { at: initial.settings.lastConnectionCheckAt, ok: initial.settings.lastConnectionCheckOk === true }
      : null,
  )

  useEffect(() => {
    if (!apiKeyConfigured) return
    let stale = false
    void fetchSettingsOptions().then((answer) => {
      if (!stale) setOptions(optionsFrom(answer))
    })
    return () => {
      stale = true
    }
  }, [apiKeyConfigured, request])

  const set = (changes: Partial<SettingsDraft>) => store.edit(changes)

  const needsOwner = isAdmin && !saved
  const missing = missingForAutoIssue(draft, { apiKeyConfigured, needsOwner })
  const dirty = Object.keys(pendingPatch(state)).length > 0

  function retryOptions() {
    setOptions({ state: 'loading' })
    setRequest((count) => count + 1)
  }

  async function reload() {
    const answer = await store.reload()
    if (!answer?.ok) return
    setOptions(optionsFrom(answer))
    router.refresh()
  }

  async function save() {
    if (await store.save({ confirm: () => window.confirm(t('settings.auto.confirm')) })) router.refresh()
  }

  async function test() {
    setTesting(true)
    setCheck(null)
    const answer = await testConnection()
    setTesting(false)
    if (!answer.ok) return setCheck(answer)
    const { connected, reason, checkedAt } = answer.data
    setLastCheck({ at: checkedAt, ok: connected })
    setCheck({ ok: connected, messageKey: reason ? `settings.refusals.${reason}` : 'settings.connection.success' })
  }

  const rates = options.state === 'ready' ? vatChoices(options.data.vatRates) : []
  if (draft.vatRate !== '' && !rates.some((rate) => rate.value === draft.vatRate)) {
    rates.unshift({ value: draft.vatRate, detail: '' })
  }
  const series = options.state === 'ready' ? options.data.series : []
  const unlisted = draft.seriesId !== '' && !series.some(({ id }) => id === draft.seriesId)
  const owner = owners.find(({ id }) => id === saved?.ownerId)
  const ownerName = (value: InvoicingOwner) => (value.name ? `${value.name} (${value.email})` : value.email)

  return (
    <div className="max-w-3xl pb-24">
      <fieldset disabled={busy !== null} aria-busy={busy !== null} className="min-w-0 space-y-6 disabled:opacity-60">
        {isAdmin && saved && (
          <p className="rounded-lg border border-line bg-surface px-4 py-3 text-sm text-text-main">
            {t('settings.owner.current', { owner: owner ? ownerName(owner) : (saved.ownerId ?? '—') })}
          </p>
        )}
        {needsOwner && (
          <Section icon={FileText} title={t('settings.owner.title')}>
            <Field id="invoicing-owner" label={t('settings.owner.label')} help={t('settings.owner.help')}>
              <select
                id="invoicing-owner"
                value={draft.ownerId}
                onChange={(event) => set({ ownerId: event.target.value })}
                className={FIELD}
              >
                <option value="">{t('settings.notChosen')}</option>
                {owners.map((value) => (
                  <option key={value.id} value={value.id}>
                    {ownerName(value)}
                  </option>
                ))}
              </select>
            </Field>
          </Section>
        )}

        <Section icon={Plug} title={t('settings.connection.title')}>
          <dl className="space-y-2">
            <div className="flex flex-wrap justify-between gap-x-4">
              <dt className="text-text-muted">{t('settings.connection.apiKeyLabel')}</dt>
              <dd>{t(apiKeyConfigured ? 'settings.connection.configured' : 'settings.connection.notConfigured')}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-4">
              <dt className="text-text-muted">{t('settings.connection.lastCheck')}</dt>
              <dd>
                {lastCheck
                  ? t(lastCheck.ok ? 'settings.connection.passed' : 'settings.connection.failed', {
                      date: formatDateTime(lastCheck.at, locale),
                    })
                  : t('settings.connection.never')}
              </dd>
            </div>
          </dl>
          {!apiKeyConfigured && <p className="break-words text-text-muted">{t('settings.connection.apiKeyHelp')}</p>}
          <button type="button" onClick={test} disabled={testing} className={BUTTON}>
            {t(testing ? 'settings.connection.testing' : 'settings.connection.test')}
          </button>
          <p role="status" className={check ? (check.ok ? 'text-emerald-400' : 'text-red-400') : 'sr-only'}>
            {check && t(check.messageKey)}
          </p>
        </Section>

        <Section icon={FileText} title={t('settings.fiscal.title')}>
          {options.state === 'loading' && (
            <p role="status" className="animate-pulse text-text-muted">
              {t('settings.fiscal.loading')}
            </p>
          )}
          {options.state === 'none' && <p className="text-text-muted">{t('settings.fiscal.needsKey')}</p>}
          {options.state === 'error' && (
            <div role="alert" className="space-y-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4">
              <p>{t(options.messageKey)}</p>
              <p className="text-text-muted">{t('settings.fiscal.savedKept')}</p>
              <button type="button" onClick={retryOptions} className={BUTTON}>
                {t('settings.fiscal.retry')}
              </button>
            </div>
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="invoicing-vat" label={t('settings.fiscal.vat')} help={t('settings.fiscal.accountant')}>
              <select
                id="invoicing-vat"
                value={draft.vatRate}
                onChange={(event) => set({ vatRate: event.target.value })}
                aria-describedby="invoicing-vat-help"
                className={FIELD}
              >
                <option value="">{t('settings.notChosen')}</option>
                {rates.map(({ value, detail }) => (
                  <option key={value} value={value}>
                    {`${new Intl.NumberFormat(locale).format(Number(value))}%${detail && ` · ${detail}`}`}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="invoicing-series" label={t('settings.fiscal.series')}>
              <select
                id="invoicing-series"
                value={draft.seriesId}
                onChange={(event) => set({ seriesId: event.target.value })}
                className={FIELD}
              >
                <option value="">{t('settings.fiscal.defaultSeries')}</option>
                {unlisted && (
                  <option value={draft.seriesId}>
                    {(draft.seriesId === saved?.seriesId && saved.seriesName) || draft.seriesId}
                  </option>
                )}
                {series.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            {needsExemption(draft) && (
              <Field id="invoicing-exemption" label={t('settings.fiscal.exemption')} help={t('settings.fiscal.exemptionHelp')}>
                <input
                  id="invoicing-exemption"
                  value={draft.exemptionCode}
                  onChange={(event) => set({ exemptionCode: event.target.value.toUpperCase().trim() })}
                  required
                  maxLength={3}
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-invalid={!isExemptionCode(draft.exemptionCode)}
                  aria-describedby="invoicing-exemption-help"
                  className={FIELD}
                />
              </Field>
            )}
          </div>
        </Section>

        <Section icon={Zap} title={t('settings.auto.title')}>
          <div className="[&_label]:flex [&_label]:min-h-11 [&_label]:items-center">
            <ToggleSwitch
              label={t('settings.auto.label')}
              checked={draft.autoIssue}
              disabled={!draft.autoIssue && missing.length > 0}
              onChange={(autoIssue) => set({ autoIssue })}
            />
          </div>
          <p className="text-text-muted">{t(draft.autoIssue ? 'settings.auto.on' : 'settings.auto.off')}</p>
          <p className="text-text-muted">{t('settings.auto.newOnly')}</p>
          {missing.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
              <p>{t('settings.auto.missingTitle')}</p>
              <ul className="mt-1 list-disc pl-5 text-text-muted">
                {missing.map((item) => (
                  <li key={item}>{t(`settings.auto.missing.${item}`)}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-line pt-4">
            <p>{t('settings.auto.waiting', { count: waiting })}</p>
            {waiting > 0 && (
              <Link
                href={`${LIST_PATH}?status=PENDING`}
                className="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
              >
                {t('settings.auto.seeWaiting')}
              </Link>
            )}
          </div>
        </Section>
      </fieldset>

      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(8.75rem+env(safe-area-inset-bottom,0px))] z-40 flex justify-end lg:bottom-24 lg:right-8"
      >
        {busy && (
          <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-text-main shadow-soft">
            {t(`settings.${busy}`)}
          </p>
        )}
        {result && (
          <div
            className={`pointer-events-auto flex max-w-md items-start gap-2 rounded-xl border bg-surface py-1 pl-4 pr-1 text-sm text-text-main shadow-soft ${
              result.ok ? 'border-emerald-500/30' : 'border-red-500/30'
            }`}
          >
            <div className="py-3">
              <p>{t(result.messageKey)}</p>
              {result.code === 'SETTINGS_CHANGED' && (
                <button type="button" onClick={reload} className={`${BUTTON} mt-2`}>
                  {t('settings.reload')}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={store.dismiss}
              aria-label={t('feedback.dismiss')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-wash hover:text-text-main"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>

      <SettingsSaveBar
        dirty={dirty}
        saving={busy === 'saving'}
        onDiscard={store.discard}
        onSave={save}
      />
    </div>
  )
}
