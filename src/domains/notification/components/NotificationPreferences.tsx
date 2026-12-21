'use client'

import { useEffect, useRef, useState } from 'react'
import { X, Settings } from 'lucide-react'
import PushSubscribeButton from './PushSubscribeButton'
import { useTranslations } from 'next-intl'

// ─── Types ────────────────────────────────────────────────────────────────────

type PrefKey =
  | 'newBookings'
  | 'payments'
  | 'cancellations'
  | 'checkInReminders'
  | 'newReviews'
  | 'systemAlerts'

type Prefs = Record<PrefKey, boolean>

const PREF_KEYS: PrefKey[] = [
  'newBookings',
  'payments',
  'cancellations',
  'checkInReminders',
  'newReviews',
  'systemAlerts',
]

// ─── Toggle row ───────────────────────────────────────────────────────────────

function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled: boolean
}) {
  return (
    <label className="flex items-center justify-between py-2.5 cursor-pointer select-none">
      <span className="text-sm text-text-main">{label}</span>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${
          checked ? 'bg-primary' : 'bg-white/10'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-surface shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </label>
  )
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  onClose: () => void
}

export default function NotificationPreferences({ onClose }: Props) {
  const t = useTranslations('Dashboard.notifications')
  const [prefs, setPrefs] = useState<Prefs | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const overlayRef = useRef<HTMLDivElement>(null)

  // Load the user's saved preferences from the server
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch('/api/settings/notifications')
        const json = (await res.json().catch(() => null)) as { data?: Prefs | null } | null
        if (!res.ok || !json?.data) throw new Error(`Request failed (${res.status})`)
        if (!cancelled) setPrefs(json.data)
      } catch (err) {
        console.error('[NotificationPreferences] load', err)
        if (!cancelled) setError(t('prefs.loadError'))
      }
    }
    void load()
    return () => { cancelled = true }
  }, [t])

  // Close on Escape
  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if (ev.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // Persist first; the UI only changes once the server confirmed.
  async function update(key: PrefKey, value: boolean) {
    setSaving(true)
    setError(null)
    try {
      const res = await fetch('/api/settings/notifications', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ [key]: value }),
      })
      const json = (await res.json().catch(() => null)) as { data?: Prefs | null } | null
      if (!res.ok || !json?.data) throw new Error(`Request failed (${res.status})`)
      setPrefs(json.data)
    } catch (err) {
      console.error('[NotificationPreferences] save', err)
      setError(t('prefs.saveError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === overlayRef.current) onClose() }}
    >
      <div className="bg-surface rounded-2xl shadow-xl w-full max-w-sm p-6 animate-in fade-in slide-in-from-bottom-4 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <Settings size={18} className="text-primary" />
            <h2 className="text-base font-bold text-text-main">
              {t('prefs.title')}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label={t('prefs.close')}
            className="p-1 text-text-muted hover:text-text-main transition-colors rounded-lg hover:bg-white/5"
          >
            <X size={18} />
          </button>
        </div>

        {/* Toggles */}
        {error && (
          <p role="alert" className="mb-3 text-xs font-medium text-primary">{error}</p>
        )}
        <div className="divide-y divide-white/10">
          {PREF_KEYS.map((key) => (
            <Toggle
              key={key}
              label={t(`prefs.${key}`)}
              checked={prefs?.[key] ?? true}
              disabled={prefs === null || saving}
              onChange={(v) => { void update(key, v) }}
            />
          ))}
        </div>

        {/* Push notifications */}
        <div className="mt-4 pt-4 border-t border-white/10">
          <p className="text-xs font-semibold uppercase tracking-widest text-text-muted mb-3">
            {t('prefs.browserTitle')}
          </p>
          <PushSubscribeButton />
        </div>
      </div>
    </div>
  )
}
