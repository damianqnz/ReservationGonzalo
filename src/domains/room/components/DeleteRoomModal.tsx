'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react'
import { sileo } from 'sileo'
import { useTranslations } from 'next-intl'

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  room:      { id: string; name: string }
  isOpen:    boolean
  onClose:   () => void
  onDeleted: () => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DeleteRoomModal({ room, isOpen, onClose, onDeleted }: Props) {
  const t = useTranslations('Dashboard.room.deleteModal')
  const tCommon = useTranslations('Dashboard.common')
  const [loading, setLoading] = useState(false)

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !loading) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, loading, onClose])

  if (!isOpen) return null

  async function handleDelete() {
    setLoading(true)

    const deletePromise = async () => {
      const res  = await fetch(`/api/rooms/${room.id}`, { method: 'DELETE' })
      const json = await res.json() as { data: unknown; error: string | null }

      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : t('errorFallback'))
      }

      onDeleted()
      onClose()
      return true
    }

    sileo.promise(deletePromise(), {
      loading: { title: t('deletingToast') },
      success: { 
        title: t('deletedTitle'), 
        description: t('deletedDesc', { name: room.name })
      },
      error: (err: unknown) => ({
        title: t('errorTitle'),
        description: err instanceof Error ? err.message : t('tryAgain')
      })
    })
    .finally(() => setLoading(false))
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget && !loading) onClose() }}
    >
      <div className="max-h-[90dvh] w-full max-w-[420px] overflow-y-auto rounded-2xl bg-surface shadow-2xl min-w-0">

        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
          <h2 className="min-w-0 break-words font-display text-lg text-text-main tracking-tight">
            {t('title')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tCommon('close')}
            disabled={loading}
            className="shrink-0 rounded-lg p-2 text-text-muted transition-colors hover:bg-wash hover:text-text-main disabled:opacity-40"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-4 py-5 sm:px-6 min-w-0">

          {/* Icon */}
          <div className="flex justify-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/10">
              <Trash2 aria-hidden="true" size={24} className="text-red-400" />
            </div>
          </div>

          {/* Warning text */}
          <div className="space-y-1 text-center text-sm text-text-main min-w-0 break-words">
            <p>
              {t('confirm')}{' '}
              <span className="font-medium text-text-main">&ldquo;{room.name}&rdquo;</span>{t('question')}
            </p>
            <p className="text-xs text-text-muted">
              {t('desc')}
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-amber-300 min-w-0">
            <AlertTriangle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
            <p className="min-w-0 break-words text-xs">
              {t('warningBefore')} <strong>{t('warningStrong')}</strong>{t('warningAfter')}
            </p>
          </div>

        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-4 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="min-h-11 rounded-xl border border-line px-5 py-2 text-sm font-medium text-text-main transition-colors hover:bg-wash disabled:opacity-40"
          >
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={loading}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-2 text-sm font-medium text-text-main transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? (
              <>
                <Loader2 aria-hidden="true" size={16} className="animate-spin" />
                {t('deleting')}
              </>
            ) : (
              <>
                <Trash2 aria-hidden="true" size={14} />
                {t('deleteButton')}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
