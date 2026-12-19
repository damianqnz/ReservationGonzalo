'use client'

import { useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

const STORAGE_KEY = 'rg-cookie-consent'

interface ConsentPayload {
  essential:  boolean
  analytics:  boolean
  marketing:  boolean
  timestamp:  string
}

function saveConsent(analytics: boolean, marketing: boolean) {
  const payload: ConsentPayload = {
    essential: true,
    analytics,
    marketing,
    timestamp: new Date().toISOString(),
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
}

function subscribeNoop() {
  return () => {}
}

function getNeedsConsentSnapshot() {
  try {
    return localStorage.getItem(STORAGE_KEY) === null
  } catch {
    // localStorage blocked (private mode, etc.) — don't show
    return false
  }
}

function getNeedsConsentServerSnapshot() {
  return false
}

export default function CookieBanner() {
  const t = useTranslations('Layout.CookieBanner')
  const [dismissed, setDismissed] = useState(false)
  const needsConsent = useSyncExternalStore(
    subscribeNoop,
    getNeedsConsentSnapshot,
    getNeedsConsentServerSnapshot,
  )
  const visible = needsConsent && !dismissed

  function acceptAll() {
    saveConsent(true, true)
    setDismissed(true)
  }

  function rejectOptional() {
    saveConsent(false, false)
    setDismissed(true)
  }

  if (!visible) return null

  return (
    <div
      role="dialog"
      aria-label={t('ariaLabel')}
      className="fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-white/10 shadow-[0_-4px_24px_rgba(0,0,0,0.4)]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        {/* Text */}
        <p className="text-sm text-text-main max-w-2xl leading-relaxed">
          {t('description')}{' '}
          <Link href="/cookies" className="underline text-text-main hover:text-primary transition-colors">
            {t('policy')}
          </Link>
          .
        </p>

        {/* Buttons */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={rejectOptional}
            className="px-4 py-2 text-sm font-semibold text-text-main border border-white/20 rounded-lg hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            {t('reject')}
          </button>
          <button
            onClick={acceptAll}
            className="px-5 py-2 text-sm font-semibold text-background bg-primary rounded-lg hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            {t('accept')}
          </button>
        </div>
      </div>
    </div>
  )
}
