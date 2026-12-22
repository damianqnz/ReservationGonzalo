'use client'

import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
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
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-[420px]">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line">
          <h2 className="text-lg font-extrabold text-text-main tracking-tight">
            {t('title')}
          </h2>
          <button
            onClick={onClose}
            aria-label={tCommon('close')}
            disabled={loading}
            className="p-2 rounded-lg text-text-muted hover:text-text-main hover:bg-wash transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">

          {/* Icon */}
          <div className="flex justify-center">
            <div className="w-14 h-14 rounded-full bg-red-500/10 flex items-center justify-center">
              <Trash2 size={24} className="text-red-400" />
            </div>
          </div>

          {/* Warning text */}
          <div className="text-sm text-text-main text-center space-y-1">
            <p>
              {t('confirm')}{' '}
              <span className="font-bold text-text-main">&ldquo;{room.name}&rdquo;</span>{t('question')}
            </p>
            <p className="text-xs text-text-muted">
              {t('desc')}
            </p>
          </div>

          <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-amber-300">
            <span className="material-symbols-outlined text-base shrink-0 mt-0.5">warning</span>
            <p className="text-xs">
              {t('warningBefore')} <strong>{t('warningStrong')}</strong>{t('warningAfter')}
            </p>
          </div>

        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-line gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-5 py-2 text-sm font-semibold text-text-main border border-line rounded-lg hover:bg-wash transition-colors disabled:opacity-40"
          >
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={loading}
            className="flex items-center gap-2 px-5 py-2 bg-red-600 text-text-main text-sm font-bold rounded-lg hover:bg-red-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                {t('deleting')}
              </>
            ) : (
              <>
                <Trash2 size={14} />
                {t('deleteButton')}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
