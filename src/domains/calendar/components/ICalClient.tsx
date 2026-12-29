'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ICalSyncRow } from '@/app/dashboard/properties/[id]/ical/page'
import { useLocale, useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import { assertOk, copyText, errorMessage } from '@/shared/lib/feedback'

interface Room {
  id: string
  name: string
}

interface ExportUrlRoom {
  roomId: string
  roomName: string
  url: string
}

interface Props {
  propertyId: string
  propertyTitle: string
  hasRooms: boolean
  rooms: Room[]
  syncs: ICalSyncRow[]
  exportUrlProperty: string
  exportUrlsRooms: ExportUrlRoom[]
}

export default function ICalClient({
  propertyId,
  propertyTitle,
  hasRooms,
  rooms,
  syncs,
  exportUrlProperty,
  exportUrlsRooms,
}: Props) {
  const t = useTranslations('Dashboard.calendar')
  const locale = useLocale()
  const router = useRouter()
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null)

  // Import form state
  const [importSource, setImportSource] = useState('')
  const [importUrl, setImportUrl] = useState('')
  const [importRoomId, setImportRoomId] = useState('')
  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)

  // Sync state per row
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  /** Copies the URL; returns false (after telling the user) when the clipboard refuses. */
  async function copyToClipboard(url: string): Promise<boolean> {
    if (!(await copyText(url))) {
      sileo.error({ title: t('ical.copyError'), description: t('ical.copyErrorHint') })
      return false
    }
    setCopiedUrl(url)
    setTimeout(() => setCopiedUrl(null), 2000)
    return true
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault()
    setImportError(null)
    setImporting(true)

    try {
      const res = await fetch('/api/ical/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          roomId: importRoomId || null,
          source: importSource,
          icalUrl: importUrl,
        }),
      })
      const json = await res.json()
      // A feed that could not be read still keeps its record, so show it either way
      router.refresh()
      // The only conflict this endpoint reports is a second calendar under the same name
      if (res.status === 409) {
        setImportError(t('ical.duplicateName'))
        return
      }
      if (!res.ok || json.error) {
        setImportError(typeof json.error === 'string' ? json.error : t('ical.importErrorFallback'))
        return
      }
      setImportSource('')
      setImportUrl('')
      setImportRoomId('')
      setImportError(json.data?.warning ? t('ical.partialSync') : null)
    } catch {
      setImportError(t('ical.networkError'))
    } finally {
      setImporting(false)
    }
  }

  async function handleSync(syncId: string) {
    setSyncingId(syncId)
    try {
      // Re-trigger import for existing sync — use the existing sync's url/source
      const sync = syncs.find((s) => s.id === syncId)
      if (!sync) return

      const res = await fetch('/api/ical/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId,
          roomId: sync.roomId,
          source: sync.source,
          icalUrl: sync.icalUrl,
        }),
      })
      const json = (await assertOk(res, t('ical.importErrorFallback'))) as { data?: { warning?: string } }
      router.refresh()
      if (json.data?.warning) sileo.error({ title: t('ical.syncError'), description: t('ical.partialSync') })
    } catch (err) {
      sileo.error({ title: t('ical.syncError'), description: errorMessage(err, t('ical.networkError')) })
    } finally {
      setSyncingId(null)
    }
  }

  async function handleDelete(syncId: string) {
    if (!confirm(t('ical.deleteConfirm'))) return
    setDeletingId(syncId)
    try {
      const res = await fetch(`/api/ical/import?syncId=${syncId}`, { method: 'DELETE' })
      await assertOk(res, t('ical.removeErrorFallback'))
      router.refresh()
    } catch (err) {
      sileo.error({ title: t('ical.removeError'), description: errorMessage(err, t('ical.networkError')) })
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8 py-8 px-4 min-w-0">
      <div>
        <h1 className="text-2xl font-bold text-text-main break-words">{t('ical.title')}</h1>
        <p className="text-sm text-text-muted mt-1 break-words">{propertyTitle}</p>
      </div>

      {/* ── Export URLs ──────────────────────────────────────────────────────── */}
      <section className="bg-surface border border-line rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
        <h2 className="text-lg font-semibold text-text-main">{t('ical.exportTitle')}</h2>
        <p className="text-sm text-text-muted">
          {t('ical.exportDesc')}
        </p>

        <div className="space-y-3">
          {/* Property-level export */}
          <ExportRow
            label={t('ical.fullProperty')}
            url={exportUrlProperty}
            copied={copiedUrl === exportUrlProperty}
            onCopy={() => copyToClipboard(exportUrlProperty)}
          />

          {/* Room-level exports */}
          {exportUrlsRooms.map((r) => (
            <ExportRow
              key={r.roomId}
              label={r.roomName}
              url={r.url}
              copied={copiedUrl === r.url}
              onCopy={() => copyToClipboard(r.url)}
            />
          ))}
        </div>
      </section>

      {/* ── Import / Sync ────────────────────────────────────────────────────── */}
      <section className="bg-surface border border-line rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
        <h2 className="text-lg font-semibold text-text-main">{t('ical.importTitle')}</h2>
        <p className="text-sm text-text-muted">
          {t('ical.importDesc')}
        </p>

        <form onSubmit={handleImport} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 [&>*]:min-w-0">
            <div>
              <label htmlFor="icalclient-1" className="block text-xs font-medium text-text-main mb-1">
                {t('ical.sourceLabel')} <span className="text-red-400">*</span>
              </label>
              <input id="icalclient-1"
                type="text"
                placeholder={t('ical.sourcePlaceholder')}
                value={importSource}
                onChange={(e) => setImportSource(e.target.value)}
                required
                className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            {hasRooms && rooms.length > 0 && (
              <div>
                <label htmlFor="icalclient-2" className="block text-xs font-medium text-text-main mb-1">
                  {t('ical.roomOptional')}
                </label>
                <select id="icalclient-2"
                  value={importRoomId}
                  onChange={(e) => setImportRoomId(e.target.value)}
                  className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">{t('ical.wholeProperty')}</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="icalclient-3" className="block text-xs font-medium text-text-main mb-1">
              {t('ical.icalUrlLabel')} <span className="text-red-400">*</span>
            </label>
            <input id="icalclient-3"
              type="url"
              placeholder="https://www.airbnb.com/calendar/ical/..."
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              required
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          {importError && (
            <p className="text-sm text-red-400">{importError}</p>
          )}

          <button
            type="submit"
            disabled={importing}
            className="bg-primary text-background px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50"
          >
            {importing ? t('ical.importing') : t('ical.addSync')}
          </button>
        </form>
      </section>

      {/* ── Active syncs ─────────────────────────────────────────────────────── */}
      {syncs.length > 0 && (
        <section className="bg-surface border border-line rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
          <h2 className="text-lg font-semibold text-text-main">{t('ical.activeTitle')}</h2>

          <div className="space-y-3">
            {syncs.map((sync) => (
              <div
                key={sync.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-wash rounded-lg border border-line"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-sm text-text-main truncate">{sync.source}</span>
                    {sync.roomName && (
                      <span className="text-xs bg-blue-500/15 text-blue-400 px-2 py-0.5 rounded-full shrink-0 truncate max-w-full">
                        {sync.roomName}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-text-muted truncate max-w-full sm:max-w-sm">{sync.icalUrl}</p>
                  <p className="text-xs text-text-muted break-words">
                    {sync.lastSyncedAt
                      ? t('ical.lastSync', { date: new Date(sync.lastSyncedAt).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }), count: sync.syncedDates })
                      : t('ical.neverSynced')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <button
                    onClick={() => handleSync(sync.id)}
                    disabled={syncingId === sync.id}
                    className="text-xs px-3 py-1.5 border border-line rounded-lg hover:bg-wash disabled:opacity-50"
                  >
                    {syncingId === sync.id ? t('ical.syncing') : t('ical.sync')}
                  </button>
                  <button
                    onClick={() => handleDelete(sync.id)}
                    disabled={deletingId === sync.id}
                    className="text-xs px-3 py-1.5 border border-red-500/30 text-red-400 rounded-lg hover:bg-red-500/10 disabled:opacity-50"
                  >
                    {deletingId === sync.id ? t('ical.removing') : t('ical.remove')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

// ─── ExportRow ────────────────────────────────────────────────────────────────

function ExportRow({
  label,
  url,
  copied,
  onCopy,
}: {
  label: string
  url: string
  copied: boolean
  onCopy: () => Promise<boolean>
}) {
  const t = useTranslations('Dashboard.calendar')
  const inputRef = useRef<HTMLInputElement>(null)

  // When the clipboard refuses, select the URL so the user can copy it by hand.
  async function handleCopy() {
    if (!(await onCopy())) inputRef.current?.select()
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
      <span className="text-sm font-medium text-text-main w-full sm:w-40 shrink-0 break-words">{label}</span>
      <div className="flex flex-1 items-center gap-2 min-w-0">
        <input
          ref={inputRef}
          readOnly
          value={url}
          className="flex-1 min-w-0 max-w-full border border-line rounded-lg px-3 py-1.5 text-xs text-text-main bg-wash truncate"
        />
        <button
          onClick={handleCopy}
          className="shrink-0 text-xs px-3 py-1.5 border border-line rounded-lg hover:bg-wash"
        >
          {copied ? t('ical.copied') : t('ical.copy')}
        </button>
        <a
          href={url}
          download
          className="shrink-0 text-xs px-3 py-1.5 bg-primary text-background rounded-lg hover:opacity-90"
        >
          .ics
        </a>
      </div>
    </div>
  )
}
