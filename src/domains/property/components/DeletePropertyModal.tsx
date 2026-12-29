'use client'

import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { sileo } from 'sileo'
import { useTranslations } from 'next-intl'

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  property:  { id: string; title: string }
  isOpen:    boolean
  onClose:   () => void
  onDeleted: () => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DeletePropertyModal({ property, isOpen, onClose, onDeleted }: Props) {
  const t = useTranslations('Dashboard.property.delete')
  const tCommon = useTranslations('Dashboard.common')
  const [confirmation, setConfirmation] = useState('')
  const [loading,      setLoading]      = useState(false)

  const canDelete = confirmation === property.title

  // Reset state when modal opens
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) setConfirmation('')
  }

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !loading) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, loading, onClose])

  if (!isOpen) return null

  async function handleDelete() {
    if (!canDelete) return
    setLoading(true)

    const deletePromise = async () => {
      const res = await fetch(`/api/properties/${property.id}`, { method: 'DELETE' })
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
        description: t('deletedDesc', { title: property.title })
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
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-[460px]">

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-line">
          <h2 className="text-lg font-extrabold text-text-main tracking-tight min-w-0 break-words">
            {t('modalTitle')}
          </h2>
          <button
            onClick={onClose}
            aria-label={tCommon('close')}
            disabled={loading}
            className="p-2 shrink-0 rounded-lg text-text-muted hover:text-text-main hover:bg-wash transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="px-4 sm:px-6 py-5 space-y-5 min-w-0">

          {/* Icon */}
          <div className="flex justify-center">
            <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center">
              <Trash2 size={28} className="text-red-400" />
            </div>
          </div>

          {/* Warning text */}
          <div className="space-y-3 text-sm text-text-main min-w-0 break-words">
            <p>
              {t('confirmBefore')}{' '}
              <span className="font-bold text-text-main">&ldquo;{property.title}&rdquo;</span>{t('question')}
            </p>

            <p className="font-semibold text-text-main">
              {t('irreversible')}
            </p>
            <ul className="space-y-1 pl-1">
              {[
                t('itemImages'),
                t('itemRooms'),
                t('itemPricing'),
                t('itemIcal'),
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="text-red-400 mt-0.5 shrink-0">•</span>
                  {item}
                </li>
              ))}
            </ul>

            <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-amber-300">
              <span className="material-symbols-outlined text-base shrink-0 mt-0.5">warning</span>
              <p className="text-xs">
                {t('warningBefore')} <strong>{t('warningStrong')}</strong>{t('warningAfter')}
              </p>
            </div>
          </div>

          {/* Confirmation input */}
          <div className="space-y-1.5">
            <label htmlFor="deletepropertymodal-1" className="block text-xs font-bold text-text-muted uppercase tracking-wider">
              {t('confirmLabel')}
            </label>
            <input id="deletepropertymodal-1"
              type="text"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder={property.title}
              disabled={loading}
              className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-300 focus:border-red-400 disabled:opacity-50"
            />
          </div>

        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between px-4 sm:px-6 py-4 border-t border-line gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-4 sm:px-5 py-2 text-sm font-semibold text-text-main border border-line rounded-lg hover:bg-wash transition-colors disabled:opacity-40"
          >
            {tCommon('cancel')}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={!canDelete || loading}
            className="flex items-center gap-2 px-4 sm:px-5 py-2 bg-red-600 text-text-main text-sm font-bold rounded-lg hover:bg-red-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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
