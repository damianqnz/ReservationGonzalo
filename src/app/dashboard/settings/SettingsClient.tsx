'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

interface SettingsClientProps {
  user: {
    name:      string | null
    email:     string
    image:     string | null
    createdAt: Date
  }
  initialEmailNotifications: boolean
  initialMaintenance:        boolean
}

type Status = { kind: 'success' | 'error'; text: string } | null

interface ApiResult {
  error?: unknown
}

/** PATCH/POST a JSON body and throw unless the response is ok. */
async function send(url: string, method: 'PATCH' | 'POST', body: unknown): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as ApiResult | null
    throw new Error(typeof json?.error === 'string' ? json.error : `Request failed (${res.status})`)
  }
}

// ─── Toggle ───────────────────────────────────────────────────────────────────

function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked:   boolean
  onChange:  () => void
  label:     string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={disabled ? undefined : onChange}
      disabled={disabled}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        disabled
          ? 'cursor-not-allowed opacity-40'
          : 'cursor-pointer'
      } ${checked ? 'bg-primary' : 'bg-white/10'}`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-surface shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  )
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function SettingsClient({
  user,
  initialEmailNotifications,
  initialMaintenance,
}: SettingsClientProps) {
  const t = useTranslations('Dashboard.settings')
  const locale = useLocale()

  // Last values known to be persisted on the server — Discard resets to these.
  const [saved, setSaved] = useState({
    name:               user.name ?? '',
    emailNotifications: initialEmailNotifications,
  })
  const [name,               setName]               = useState(saved.name)
  const [emailNotifications, setEmailNotifications] = useState(saved.emailNotifications)
  const [saving,             setSaving]             = useState(false)
  const [status,             setStatus]             = useState<Status>(null)

  // Maintenance mode saves immediately (it affects the public site), from server state.
  const [maintenance,        setMaintenance]        = useState(initialMaintenance)
  const [maintenanceLoading, setMaintenanceLoading] = useState(false)

  const dirty = name.trim() !== saved.name || emailNotifications !== saved.emailNotifications

  async function handleSave() {
    const trimmed = name.trim()
    if (!trimmed) {
      setStatus({ kind: 'error', text: t('nameRequired') })
      return
    }

    setSaving(true)
    setStatus(null)
    const next = { ...saved }
    let failed = false

    if (trimmed !== saved.name) {
      try {
        await send('/api/settings/profile', 'PATCH', { name: trimmed })
        next.name = trimmed
        setName(trimmed)
      } catch (error) {
        console.error('[SettingsClient] profile', error)
        failed = true
      }
    }

    if (emailNotifications !== saved.emailNotifications) {
      try {
        await send('/api/settings/notifications', 'PATCH', { email: emailNotifications })
        next.emailNotifications = emailNotifications
      } catch (error) {
        console.error('[SettingsClient] notifications', error)
        failed = true
      }
    }

    setSaved(next)
    setStatus(failed ? { kind: 'error', text: t('saveError') } : { kind: 'success', text: t('saved') })
    setSaving(false)
  }

  function handleDiscard() {
    setName(saved.name)
    setEmailNotifications(saved.emailNotifications)
    setStatus(null)
  }

  async function handleMaintenance(enable: boolean) {
    if (enable) {
      const ok = window.confirm(t('confirmMaintenance'))
      if (!ok) return
    }

    setMaintenanceLoading(true)
    setStatus(null)
    try {
      await send('/api/settings/maintenance', 'POST', { enabled: enable })
      setMaintenance(enable)
    } catch (error) {
      console.error('[SettingsClient] maintenance', error)
      setStatus({ kind: 'error', text: t('maintenanceError') })
    } finally {
      setMaintenanceLoading(false)
    }
  }

  const memberSince = new Date(user.createdAt).toLocaleDateString(locale, {
    day:   '2-digit',
    month: 'long',
    year:  'numeric',
  })

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-3xl font-extrabold text-text-main tracking-tight">{t('title')}</h2>
        <p className="text-text-muted mt-1">{t('subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-20">
        <div className="lg:col-span-8 space-y-8">

          {/* ── Informações da Conta ─────────────────────────────────────── */}
          <section className="bg-surface rounded-lg shadow-sm border border-white/10 overflow-hidden">
            <div className="px-8 py-5 border-b border-white/10 bg-white/5">
              <h3 className="font-bold text-text-main flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">person</span>
                {t('accountTitle')}
              </h3>
            </div>
            <div className="p-8 space-y-6">
              <div className="flex items-center gap-4">
                {user.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.image}
                    alt={saved.name || t('avatarAlt')}
                    className="w-16 h-16 rounded-full object-cover border-2 border-white/10"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xl">
                    {(saved.name || user.email).slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="font-bold text-text-main">{saved.name || '—'}</p>
                  <p className="text-sm text-text-muted">{user.email}</p>
                  <p className="text-xs text-text-muted mt-0.5">{t('memberSince', { date: memberSince })}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label htmlFor="settings-name" className="text-sm font-bold text-text-muted uppercase tracking-wider">{t('nameLabel')}</label>
                  <input
                    id="settings-name"
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2.5 text-sm focus:ring-primary focus:border-primary ring-0 transition-all"
                    type="text"
                    value={name}
                    maxLength={100}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t('namePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="settings-email" className="text-sm font-bold text-text-muted uppercase tracking-wider">{t('emailLabel')}</label>
                  <input
                    id="settings-email"
                    className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-2.5 text-sm focus:ring-primary focus:border-primary ring-0 transition-all"
                    type="email"
                    defaultValue={user.email}
                    readOnly
                  />
                </div>
              </div>
            </div>
          </section>

          {/* ── Preferências de Notificação ──────────────────────────────── */}
          <section className="bg-surface rounded-lg shadow-sm border border-white/10 overflow-hidden">
            <div className="px-8 py-5 border-b border-white/10 bg-white/5">
              <h3 className="font-bold text-text-main flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">notifications_active</span>
                {t('notifTitle')}
              </h3>
            </div>
            <div className="p-8">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-bold text-text-main text-sm">{t('emailNotifTitle')}</p>
                  <p className="text-xs text-text-muted">{t('emailNotifDesc')}</p>
                </div>
                <Toggle
                  label={t('emailNotifTitle')}
                  checked={emailNotifications}
                  onChange={() => setEmailNotifications(!emailNotifications)}
                />
              </div>
            </div>
          </section>

          {/* ── Preferências ─────────────────────────────────────────────── */}
          <section className="bg-surface rounded-lg shadow-sm border border-white/10 overflow-hidden">
            <div className="px-8 py-5 border-b border-white/10 bg-white/5">
              <h3 className="font-bold text-text-main flex items-center gap-2">
                <span className="material-symbols-outlined text-primary">tune</span>
                {t('prefsTitle')}
              </h3>
            </div>
            <div className="p-8">
              {/* Maintenance Mode */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-bold text-text-main text-sm">{t('maintenanceTitle')}</p>
                  <p className="text-xs text-text-muted">
                    {t('maintenanceDesc')}
                  </p>
                  {maintenance && (
                    <span className="inline-flex items-center gap-1 mt-1.5 text-[10px] font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full">
                      <span className="material-symbols-outlined text-xs">warning</span>
                      {t('maintenanceActive')}
                    </span>
                  )}
                </div>
                <div className="shrink-0 pt-0.5">
                  {maintenanceLoading ? (
                    <span className="text-xs text-text-muted">...</span>
                  ) : (
                    <Toggle
                      label={t('maintenanceTitle')}
                      checked={maintenance}
                      onChange={() => handleMaintenance(!maintenance)}
                    />
                  )}
                </div>
              </div>
            </div>
          </section>

        </div>

        {/* ── Sidebar ──────────────────────────────────────────────────────── */}
        <div className="lg:col-span-4">
          <div className="bg-primary rounded-lg p-8 text-background shadow-sm relative overflow-hidden">
            <div className="relative z-10">
              <h4 className="text-xl font-bold tracking-tight">{t('adminStatusTitle')}</h4>
              <p className="text-white/70 text-sm mt-1">{t('adminStatusDesc')}</p>
              <div className="mt-8 space-y-4">
                <div className="flex items-center justify-between text-sm border-b border-white/10 pb-2">
                  <span className="text-white/60">{t('memberSinceLabel')}</span>
                  <span className="font-bold">{memberSince}</span>
                </div>
                <div className="flex items-center justify-between text-sm border-b border-white/10 pb-2">
                  <span className="text-white/60">{t('roleLabel')}</span>
                  <span className="font-bold">{t('roleOwner')}</span>
                </div>
              </div>
            </div>
            <div className="absolute -right-10 -bottom-10 w-40 h-40 bg-white/10 rounded-full blur-3xl" />
          </div>
        </div>
      </div>

      {/* ── Sticky save bar ──────────────────────────────────────────────────── */}
      <div className="fixed bottom-0 right-0 left-64 bg-surface/80 backdrop-blur-md border-t border-white/10 px-8 py-4 flex items-center justify-end gap-4 z-20">
        <p
          role={status?.kind === 'error' ? 'alert' : 'status'}
          className={`mr-auto text-sm font-medium ${status?.kind === 'error' ? 'text-primary' : 'text-text-muted'}`}
        >
          {status?.text}
        </p>
        <button
          type="button"
          onClick={handleDiscard}
          disabled={!dirty || saving}
          className="px-6 py-2.5 rounded-lg border border-white/10 text-text-muted font-bold text-sm hover:bg-white/5 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('discardChanges')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || saving}
          className="px-8 py-2.5 rounded-lg bg-primary text-background font-bold text-sm shadow-lg shadow-red-900/10 hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? t('saving') : t('saveSettings')}
        </button>
      </div>

      {/* ── Signature ────────────────────────────────────────────────────────── */}
      <div className="border-t border-white/10 pt-8 pb-24 text-center space-y-1">
        <p className="font-mono text-sm text-text-muted tracking-tight">Darkcoder97</p>
        <p className="text-xs text-text-muted">{t('version')}</p>
        <p className="text-xs text-text-muted">{new Date().getFullYear()} © ReservationGonzalo</p>
      </div>
    </div>
  )
}
