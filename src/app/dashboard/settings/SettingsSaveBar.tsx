'use client'

import { useTranslations } from 'next-intl'

interface SettingsSaveBarProps {
  dirty: boolean
  saving: boolean
  onDiscard: () => void
  onSave: () => void
}

export default function SettingsSaveBar({ dirty, saving, onDiscard, onSave }: SettingsSaveBarProps) {
  const t = useTranslations('Dashboard.settings')

  if (!dirty && !saving) return null

  return (
    <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] left-0 right-0 z-20 mb-0 flex items-center justify-end gap-2 border-t border-line bg-surface px-4 py-3 sm:gap-3 sm:px-6 lg:bottom-0 lg:left-64 lg:right-0 lg:bg-surface/80 lg:px-8 lg:py-4 lg:backdrop-blur-md">
      <button
        type="button"
        onClick={onDiscard}
        disabled={saving}
        className="flex min-h-11 flex-1 items-center justify-center rounded-lg border border-line px-2.5 py-2 text-center text-[11px] font-medium leading-tight text-text-muted transition-colors hover:bg-wash active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-6 sm:py-2.5 sm:text-sm"
      >
        {t('discardChanges')}
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-primary px-2.5 py-2 text-center text-[11px] font-medium leading-tight text-background shadow-lg shadow-red-900/10 transition-[opacity,transform] hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none sm:px-8 sm:py-2.5 sm:text-sm"
      >
        {saving ? t('saving') : t('saveSettings')}
      </button>
    </div>
  )
}
