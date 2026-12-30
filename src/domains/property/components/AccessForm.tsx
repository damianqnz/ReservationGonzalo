'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { sileo } from 'sileo'
import { useTranslations } from 'next-intl'
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Save } from 'lucide-react'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'
import { ACCESS_HOURS_MAX, ACCESS_HOURS_MIN, missingAccessData } from '@/domains/property/lib/accessData'

/** DOM id of the control bound to a form field, shared by `field()` and its `Label`. */
const fieldId = (name: string) => `property-access-${name}`

// ─── Types ────────────────────────────────────────────────────────────────────

interface AccessData {
  id:                 string
  title:              string
  accessCode:         string | null
  wifiName:           string | null
  wifiPassword:       string | null
  floor:              string | null
  accessInstructions: string | null
  contactPhone:       string | null
  accessAutoSend:        boolean
  accessSendHoursBefore: number
}

interface Props {
  property: AccessData
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AccessForm({ property: initial }: Props) {
  const t = useTranslations('Dashboard.property.access')
  const tCommon = useTranslations('Dashboard.common')
  const router = useRouter()

  const [form, setForm] = useState({
    accessCode:         initial.accessCode         ?? '',
    wifiName:           initial.wifiName           ?? '',
    wifiPassword:       initial.wifiPassword       ?? '',
    floor:              initial.floor              ?? '',
    accessInstructions: initial.accessInstructions ?? '',
    contactPhone:       initial.contactPhone       ?? '',
  })
  const [autoSend,     setAutoSend]     = useState(initial.accessAutoSend)
  const [hours,        setHours]        = useState(String(initial.accessSendHoursBefore))
  const [saving,       setSaving]       = useState(false)
  const [showWifiPass, setShowWifiPass] = useState(false)

  const hoursNumber = Number(hours)
  const hoursValid =
    Number.isInteger(hoursNumber) && hoursNumber >= ACCESS_HOURS_MIN && hoursNumber <= ACCESS_HOURS_MAX
  const range = { min: ACCESS_HOURS_MIN, max: ACCESS_HOURS_MAX }
  const missing = missingAccessData(form)
  const leftOut = (
    [
      ['accessCode', 'codeLabel'],
      ['wifiName', 'wifiNameLabel'],
      ['floor', 'floorLabel'],
      ['accessInstructions', 'instructionsLabel'],
      ['contactPhone', 'contactLabel'],
    ] as const
  )
    .filter(([name]) => !form[name].trim())
    .map(([, label]) => t(label))

  function field(name: keyof typeof form) {
    return {
      id:       fieldId(name),
      name,
      value:    form[name],
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((prev) => ({ ...prev, [name]: e.target.value })),
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)

    const savePromise = async () => {
      const res = await fetch(`/api/properties/${initial.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessCode:         form.accessCode         || null,
          wifiName:           form.wifiName           || null,
          wifiPassword:       form.wifiPassword       || null,
          floor:              form.floor              || null,
          accessInstructions: form.accessInstructions || null,
          contactPhone:       form.contactPhone       || null,
          accessAutoSend:     autoSend,
          ...(hoursValid && { accessSendHoursBefore: hoursNumber }),
        }),
      })

      if (!res.ok) throw new Error(t('errorFallback'))
      router.refresh()
      return res
    }

    sileo.promise(savePromise(), {
      loading: { title: t('savingToast') },
      success: { 
        title: t('savedTitle'), 
        description: t('savedDesc') 
      },
      error: { 
        title: t('errorTitle'), 
        description: t('errorDesc') 
      }
    })
    .finally(() => setSaving(false))
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0">
        {/* Access code */}
        <div>
          <Label htmlFor={fieldId('accessCode')}>{t('codeLabel')}</Label>
          <Input {...field('accessCode')} placeholder={t('codePlaceholder')} />
        </div>

        {/* WiFi name */}
        <div>
          <Label htmlFor={fieldId('wifiName')}>{t('wifiNameLabel')}</Label>
          <Input {...field('wifiName')} placeholder={t('wifiNamePlaceholder')} />
        </div>

        {/* WiFi password */}
        <div>
          <Label htmlFor={fieldId('wifiPassword')}>{t('wifiPasswordLabel')}</Label>
          <div className="relative min-w-0">
            <input
              {...field('wifiPassword')}
              type={showWifiPass ? 'text' : 'password'}
              placeholder="••••••••"
              className="w-full min-w-0 border border-line rounded-lg px-3 py-2 pr-10 text-sm focus:ring-primary focus:border-primary outline-none"
            />
            <button
              type="button"
              onClick={() => setShowWifiPass((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-main"
            >
              {showWifiPass ? (
                <EyeOff aria-hidden="true" size={18} />
              ) : (
                <Eye aria-hidden="true" size={18} />
              )}
            </button>
          </div>
        </div>

        {/* Floor */}
        <div>
          <Label htmlFor={fieldId('floor')}>{t('floorLabel')}</Label>
          <Input {...field('floor')} placeholder={t('floorPlaceholder')} />
        </div>

        {/* Contact phone */}
        <div>
          <Label htmlFor={fieldId('contactPhone')}>{t('contactLabel')}</Label>
          <Input {...field('contactPhone')} type="tel" placeholder={t('contactPlaceholder')} />
        </div>

        {/* Instructions — full width */}
        <div className="md:col-span-2">
          <Label htmlFor={fieldId('accessInstructions')}>{t('instructionsLabel')}</Label>
          <textarea
            {...field('accessInstructions')}
            rows={4}
            placeholder={t('instructionsPlaceholder')}
            className="w-full min-w-0 border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none resize-none"
          />
        </div>
      </div>

      <fieldset className="space-y-4 border-t border-line pt-6">
        <legend className="sr-only">{t('sendTitle')}</legend>
        <h2 aria-hidden="true" className="font-display text-xl text-text-main">{t('sendTitle')}</h2>
        <ToggleSwitch
          checked={autoSend}
          onChange={setAutoSend}
          label={t('autoLabel')}
          helper={t(autoSend ? 'autoHelp' : 'autoOffHelp')}
        />
        {autoSend && (
          <div>
            <Label htmlFor={fieldId('hours')}>{t('hoursLabel')}</Label>
            <input
              id={fieldId('hours')}
              type="number"
              inputMode="numeric"
              min={ACCESS_HOURS_MIN}
              max={ACCESS_HOURS_MAX}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              aria-invalid={!hoursValid}
              aria-describedby={`${fieldId('hours')}-help`}
              className="w-32 border border-line rounded-lg px-3 py-2 text-base focus:ring-primary focus:border-primary outline-none"
            />
            <p id={`${fieldId('hours')}-help`} className={`mt-1 text-sm ${hoursValid ? 'text-text-muted' : 'text-red-300'}`}>
              {t(hoursValid ? 'hoursHelp' : 'hoursError', range)}
            </p>
          </div>
        )}

        <div aria-live="polite" className="rounded-lg border border-line p-3 text-sm">
          {missing.length ? (
            <div className="flex items-start gap-2">
              <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-amber-300" />
              <div className="min-w-0 text-text-main">
                <p>{t('previewMissing')}</p>
                <ul>
                  {missing.map((key) => (
                    <li key={key}>{t(`missing.${key}`)}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2">
              <CheckCircle2 aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <p className="text-text-main">{t('previewReady')}</p>
                {leftOut.length > 0 && (
                  <p className="mt-1 break-words text-text-muted">{t('previewOptional', { fields: leftOut.join(', ') })}</p>
                )}
              </div>
            </div>
          )}
        </div>
      </fieldset>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-line">
        <button
          type="button"
          onClick={() => router.push(`/dashboard/properties/${initial.id}`)}
          className="px-4 py-2 text-sm font-semibold text-text-main hover:bg-wash rounded-lg transition-all"
        >
          {tCommon('cancel')}
        </button>
        <button
          type="submit"
          disabled={saving || (autoSend && !hoursValid)}
          className="flex items-center gap-2 px-6 py-2.5 bg-primary text-background text-sm font-bold rounded-lg hover:opacity-90 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {saving ? tCommon('saving') : t('saveChanges')}
          <Save aria-hidden="true" size={16} />
        </button>
      </div>
    </form>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-bold uppercase tracking-widest text-text-muted mb-1.5 break-words">
      {children}
    </label>
  )
}

function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
    />
  )
}
