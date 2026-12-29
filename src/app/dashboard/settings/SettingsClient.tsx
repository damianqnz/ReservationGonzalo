'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'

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
    <div className="space-y-6 sm:space-y-8">
      <div>
        <h2 className="break-words font-display text-2xl text-text-main tracking-tight sm:text-3xl">{t('title')}</h2>
        <p className="mt-1 text-text-muted">{t('subtitle')}</p>
      </div>

      <div className="grid grid-cols-1 gap-6 pb-24 lg:grid-cols-12 lg:gap-8 lg:pb-20">
        <div className="lg:col-span-8 space-y-8">

          {/* ── Informações da Conta ─────────────────────────────────────── */}
          <section className="bg-surface rounded-lg shadow-sm border border-line overflow-hidden">
            <div className="border-b border-line bg-wash px-4 py-4 sm:px-8 sm:py-5">
              <h3 className="flex items-center gap-2 font-medium text-text-main">
                <span className="material-symbols-outlined text-primary">person</span>
                {t('accountTitle')}
              </h3>
            </div>
            <div className="space-y-6 p-4 sm:p-8">
              <div className="flex min-w-0 items-center gap-4">
                {user.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.image}
                    alt={saved.name || t('avatarAlt')}
                    className="w-16 h-16 rounded-full object-cover border-2 border-line"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xl">
                    {(saved.name || user.email).slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="break-words font-medium text-text-main">{saved.name || '—'}</p>
                  <p className="break-all text-sm text-text-muted">{user.email}</p>
                  <p className="mt-0.5 text-xs text-text-muted">{t('memberSince', { date: memberSince })}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label htmlFor="settings-name" className="text-sm font-bold text-text-muted uppercase tracking-wider">{t('nameLabel')}</label>
                  <input
                    id="settings-name"
                    className="w-full bg-wash border border-line rounded-lg px-4 py-2.5 text-sm focus:ring-primary focus:border-primary ring-0 transition-all"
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
                    className="w-full bg-wash border border-line rounded-lg px-4 py-2.5 text-sm focus:ring-primary focus:border-primary ring-0 transition-all"
                    type="email"
                    defaultValue={user.email}
                    readOnly
                  />
                </div>
              </div>
            </div>
          </section>

          {/* ── Preferências de Notificação ──────────────────────────────── */}
          <section className="bg-surface rounded-lg shadow-sm border border-line overflow-hidden">
            <div className="border-b border-line bg-wash px-4 py-4 sm:px-8 sm:py-5">
              <h3 className="flex items-center gap-2 font-medium text-text-main">
                <span className="material-symbols-outlined text-primary">notifications_active</span>
                {t('notifTitle')}
              </h3>
            </div>
            <div className="p-4 sm:p-8">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-main">{t('emailNotifTitle')}</p>
                  <p className="break-words text-xs text-text-muted">{t('emailNotifDesc')}</p>
                </div>
                <ToggleSwitch
                  label={t('emailNotifTitle')}
                  hideLabel
                  checked={emailNotifications}
                  onChange={setEmailNotifications}
                />
              </div>
            </div>
          </section>

          {/* ── Preferências ─────────────────────────────────────────────── */}
          <section className="bg-surface rounded-lg shadow-sm border border-line overflow-hidden">
            <div className="border-b border-line bg-wash px-4 py-4 sm:px-8 sm:py-5">
              <h3 className="flex items-center gap-2 font-medium text-text-main">
                <span className="material-symbols-outlined text-primary">tune</span>
                {t('prefsTitle')}
              </h3>
            </div>
            <div className="p-4 sm:p-8">
              {/* Maintenance Mode */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text-main">{t('maintenanceTitle')}</p>
                  <p className="break-words text-xs text-text-muted">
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
                    <ToggleSwitch
                      label={t('maintenanceTitle')}
                      hideLabel
                      checked={maintenance}
                      onChange={(value) => { void handleMaintenance(value) }}
                    />
                  )}
                </div>
              </div>
            </div>
          </section>

        </div>

        {/* ── Sidebar ──────────────────────────────────────────────────────── */}
        <div className="lg:col-span-4">
          <div className="relative overflow-hidden rounded-lg bg-primary p-5 text-background shadow-sm sm:p-8">
            <div className="relative z-10">
              <h4 className="text-xl font-medium tracking-tight">{t('adminStatusTitle')}</h4>
              <p className="mt-1 text-sm text-background/80">{t('adminStatusDesc')}</p>
              <div className="mt-6 space-y-4 sm:mt-8">
                <div className="flex items-center justify-between gap-2 border-b border-background/25 pb-2 text-sm">
                  <span className="shrink-0 text-background/70">{t('memberSinceLabel')}</span>
                  <span className="break-words text-right font-medium">{memberSince}</span>
                </div>
                <div className="flex items-center justify-between gap-2 border-b border-background/25 pb-2 text-sm">
                  <span className="shrink-0 text-background/70">{t('roleLabel')}</span>
                  <span className="break-words text-right font-medium">{t('roleOwner')}</span>
                </div>
              </div>
            </div>
            <div className="absolute -right-10 -bottom-10 w-40 h-40 bg-background/10 rounded-full blur-3xl" />
          </div>
        </div>
      </div>

      {/* ── Sticky save bar ──────────────────────────────────────────────────── */}
      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] left-0 right-0 z-20 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/80 px-4 py-3 backdrop-blur-md sm:gap-3 sm:px-6 lg:bottom-0 lg:left-64 lg:right-0 lg:px-8 lg:py-4">
        <p
          role={status?.kind === 'error' ? 'alert' : 'status'}
          className={`order-first w-full text-xs font-medium empty:hidden sm:order-none sm:mr-auto sm:w-auto sm:text-sm ${status?.kind === 'error' ? 'text-primary' : 'text-text-muted'}`}
        >
          {status?.text}
        </p>
        <button
          type="button"
          onClick={handleDiscard}
          disabled={!dirty || saving}
          className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-2.5 py-2 text-center text-[11px] font-medium leading-tight text-text-muted transition-colors hover:bg-wash active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-6 sm:py-2.5 sm:text-sm"
        >
          {t('discardChanges')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={!dirty || saving}
          className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-primary px-2.5 py-2 text-center text-[11px] font-medium leading-tight text-background shadow-lg shadow-red-900/10 transition-[opacity,transform] hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-8 sm:py-2.5 sm:text-sm"
        >
          {saving ? t('saving') : t('saveSettings')}
        </button>
      </div>

      {/* ── Signature ────────────────────────────────────────────────────────── */}
      <div className="border-t border-line pt-8 pb-24 text-center space-y-1">
        <p className="font-mono text-sm text-text-muted tracking-tight">Darkcoder97</p>
        <p className="text-xs text-text-muted">{t('version')}</p>
        <p className="text-xs text-text-muted">{new Date().getFullYear()} © ReservationGonzalo</p>
      </div>
    </div>
  )
}
