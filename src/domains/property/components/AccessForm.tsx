'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { sileo } from 'sileo'
import { useTranslations } from 'next-intl'
import { Eye, EyeOff, Save } from 'lucide-react'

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
  const [saving,       setSaving]       = useState(false)
  const [showWifiPass, setShowWifiPass] = useState(false)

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
          disabled={saving}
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
