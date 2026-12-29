'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PropertyInfo {
  id:    string
  title: string
  slug:  string
}

interface Props {
  property: PropertyInfo
  isOpen:   boolean
  onClose:  () => void
}

// ─── Actions config ───────────────────────────────────────────────────────────

function getActions(id: string) {
  return [
    {
      icon:        'edit',
      actionKey:   'edit',
      href:        `/dashboard/properties/${id}/edit`,
    },
    {
      icon:        'calendar_month',
      actionKey:   'reservations',
      href:        `/dashboard/reservations?propertyId=${id}`,
    },
    {
      icon:        'photo_library',
      actionKey:   'images',
      href:        `/dashboard/properties/${id}/images`,
    },
    {
      icon:        'bed',
      actionKey:   'rooms',
      href:        `/dashboard/properties/${id}/rooms`,
    },
    {
      icon:        'sell',
      actionKey:   'pricing',
      href:        `/dashboard/properties/${id}/pricing`,
    },
    {
      icon:        'event_sync',
      actionKey:   'ical',
      href:        `/dashboard/properties/${id}/ical`,
    },
    {
      icon:        'key',
      actionKey:   'access',
      href:        `/dashboard/properties/${id}/access`,
    },
  ]
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function PropertyManageModal({ property, isOpen, onClose }: Props) {
  const t = useTranslations('Dashboard.property.manage')
  const tCommon = useTranslations('Dashboard.common')
  const router  = useRouter()
  const actions = getActions(property.id)

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  function navigate(href: string) {
    onClose()
    router.push(href)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-[520px]">

        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-line">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-widest text-text-muted">{t('label')}</p>
            <h2 className="text-lg font-extrabold text-text-main tracking-tight truncate max-w-full sm:max-w-[360px]">
              {property.title}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label={tCommon('close')}
            className="p-2 shrink-0 rounded-lg text-text-muted hover:text-text-main hover:bg-wash transition-colors"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Grid */}
        <div className="p-4 sm:p-5 grid grid-cols-2 gap-3 [&>*]:min-w-0">
          {actions.map((action) => (
            <button
              key={action.href}
              onClick={() => navigate(action.href)}
              className="flex flex-col items-center gap-2 p-4 sm:p-5 rounded-xl border border-line hover:bg-wash hover:border-line transition-colors text-center cursor-pointer min-w-0"
            >
              <span className="material-symbols-outlined text-3xl text-text-main">
                {action.icon}
              </span>
              <span className="text-sm font-bold text-text-main break-words">{t(`actions.${action.actionKey}.title`)}</span>
              <span className="text-[11px] text-text-muted leading-snug break-words">{t(`actions.${action.actionKey}.desc`)}</span>
            </button>
          ))}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-4 border-t border-line flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2 bg-primary text-background text-sm font-bold rounded-lg hover:opacity-90 transition-opacity"
          >
            {tCommon('close')}
          </button>
        </div>
      </div>
    </div>
  )
}
