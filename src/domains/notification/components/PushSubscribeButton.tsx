'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { Bell, BellOff, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { sileo } from 'sileo'
import { assertOk, errorMessage } from '@/shared/lib/feedback'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64  = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw     = atob(base64)
  const output  = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i)
  }
  return output
}

// ─── Push support detection ───────────────────────────────────────────────────

function subscribeNoop() {
  return () => {}
}

function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window
}

function getSupportedServerSnapshot() {
  return true
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function PushSubscribeButton() {
  const t = useTranslations('Dashboard.notifications')
  const [status, setStatus] = useState<'idle' | 'loading' | 'subscribed' | 'denied' | 'unsupported'>('idle')
  const supported = useSyncExternalStore(subscribeNoop, isPushSupported, getSupportedServerSnapshot)

  useEffect(() => {
    if (!supported || !isPushSupported()) return

    // Check if already subscribed
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (sub) setStatus('subscribed')
      })
      .catch(() => {/* ignore */})
  }, [supported])

  async function handleSubscribe() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setStatus('unsupported')
      return
    }

    setStatus('loading')

    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setStatus('denied')
        return
      }

      const reg = await navigator.serviceWorker.register('/sw.js')
      await navigator.serviceWorker.ready

      const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
      if (!vapidKey) throw new Error('VAPID public key not configured')

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly:      true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      })

      try {
        const res = await fetch('/api/push/subscribe', {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ subscription: sub.toJSON() }),
        })
        await assertOk(res, t('push.subscribeErrorFallback'))
      } catch (err) {
        // Don't keep a browser subscription the server doesn't know about.
        await sub.unsubscribe().catch(() => false)
        throw err
      }

      setStatus('subscribed')
    } catch (err) {
      console.error('[PushSubscribeButton]', err)
      sileo.error({ title: t('push.subscribeError'), description: errorMessage(err, t('push.subscribeErrorFallback')) })
      setStatus('idle')
    }
  }

  async function handleUnsubscribe() {
    setStatus('loading')
    try {
      const reg = await navigator.serviceWorker.ready
      const sub = await reg.pushManager.getSubscription()
      if (sub) {
        // Server first: if it keeps the endpoint, stay subscribed and tell the user.
        const res = await fetch('/api/push/subscribe', {
          method:  'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ endpoint: sub.endpoint }),
        })
        await assertOk(res, t('push.unsubscribeErrorFallback'))
        await sub.unsubscribe()
      }
      setStatus('idle')
    } catch (err) {
      console.error('[PushSubscribeButton]', err)
      sileo.error({ title: t('push.unsubscribeError'), description: errorMessage(err, t('push.unsubscribeErrorFallback')) })
      setStatus('subscribed')
    }
  }

  if (!supported || status === 'unsupported') {
    return (
      <p className="text-xs text-text-muted">
        {t('push.unsupported')}
      </p>
    )
  }

  if (status === 'subscribed') {
    return (
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium text-emerald-400">
          <Bell size={15} />
          {t('push.active')}
        </div>
        <button
          onClick={handleUnsubscribe}
          className="flex items-center gap-1.5 text-xs text-text-muted hover:text-primary transition-colors"
        >
          <BellOff size={13} />
          {t('push.disable')}
        </button>
      </div>
    )
  }

  if (status === 'denied') {
    return (
      <p className="text-xs text-amber-400">
        {t('push.denied')}
      </p>
    )
  }

  return (
    <button
      onClick={handleSubscribe}
      disabled={status === 'loading'}
      className="flex items-center gap-2 w-full px-3 py-2 text-sm font-medium bg-primary text-background rounded-lg hover:opacity-90 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {status === 'loading' ? (
        <Loader2 size={15} className="animate-spin" />
      ) : (
        <Bell size={15} />
      )}
      {status === 'loading' ? t('push.activating') : t('push.enable')}
    </button>
  )
}
