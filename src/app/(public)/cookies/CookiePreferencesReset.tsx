'use client'

import { useTranslations } from 'next-intl'

export default function CookiePreferencesReset() {
  const t = useTranslations('Legal.cookies')

  function handleReset() {
    localStorage.removeItem('rg-cookie-consent')
    window.location.reload()
  }

  return (
    <button
      onClick={handleReset}
      className="my-3 px-4 py-2 text-sm font-semibold text-primary border border-primary/40 rounded-lg hover:bg-primary/5 transition-colors"
    >
      {t('reset')}
    </button>
  )
}
