'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { EyeOff, Loader2, Send } from 'lucide-react'
import { planStatusPatch } from '@/domains/property/lib/propertyDraft'

interface Props {
  propertyId: string
  status: string
}

export default function PropertyStatusButton({ propertyId, status }: Props) {
  const t = useTranslations('Dashboard.property.hub')
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [isRefreshing, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const pending = saving || isRefreshing

  const published = status === 'ACTIVE'
  const action = published ? 'unpublish' : 'publish'

  async function handleClick() {
    if (pending) return
    setSaving(true)
    setError(null)
    try {
      const plan = planStatusPatch(propertyId, action)
      const res = await fetch(plan.url, {
        method: plan.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan.body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setError(
          typeof json?.error === 'string' && json.error
            ? json.error
            : t(action === 'publish' ? 'publishError' : 'unpublishError'),
        )
        return
      }
      startTransition(() => {
        router.refresh()
      })
    } catch {
      setError(t('connectionError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={pending}
        className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-60 sm:w-auto ${
          published
            ? 'border border-line bg-surface text-text-main'
            : 'bg-primary text-background'
        }`}
      >
        {pending ? (
          <Loader2 aria-hidden="true" size={16} className="animate-spin" />
        ) : published ? (
          <EyeOff aria-hidden="true" size={16} />
        ) : (
          <Send aria-hidden="true" size={16} />
        )}
        {pending
          ? t(published ? 'unpublishing' : 'publishing')
          : t(published ? 'unpublish' : 'publish')}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-400 break-words">
          {error}
        </p>
      )}
    </div>
  )
}
