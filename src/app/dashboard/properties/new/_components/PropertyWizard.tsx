'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, Loader2, Send } from 'lucide-react'
import StepIndicator from './StepIndicator'
import StepEssentials from './StepEssentials'
import StepSpaceLocation from './StepSpaceLocation'
import StepPriceRules from './StepPriceRules'
import StepReview from './StepReview'
import {
  PROPERTY_DRAFT_INITIAL,
  generateSlug,
  planPropertySave,
  planStatusPatch,
  validatePropertyDraft,
  validatePropertyDraftStep,
  type PropertyDraftErrors,
  type PropertyDraftForm,
  type PropertySpaceConfig,
} from '@/domains/property/lib/propertyDraft'
import type { RoomDraft } from './types'

type WizardStep = 1 | 2 | 3 | 4

export default function PropertyWizard() {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  const router = useRouter()

  const [step, setStep] = useState<WizardStep>(1)
  const [form, setForm] = useState<PropertyDraftForm>(PROPERTY_DRAFT_INITIAL)
  const [spaceConfig, setSpaceConfig] = useState<PropertySpaceConfig>({ bedsList: [], services: [] })
  const [slugManual, setSlugManual] = useState(false)
  const [propertyId, setPropertyId] = useState<string | null>(null)
  const [rooms, setRooms] = useState<RoomDraft[]>([])
  const [errors, setErrors] = useState<PropertyDraftErrors>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'publish' | null>(null)

  function setField<K extends keyof PropertyDraftForm>(field: K, value: PropertyDraftForm[K]) {
    setForm((prev) => {
      const next = { ...prev, [field]: value }
      if (field === 'title' && !slugManual && typeof value === 'string') {
        next.slug = generateSlug(value)
      }
      return next
    })
    setErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  function handleBack() {
    setApiError(null)
    setErrors({})
    if (step > 1) {
      setStep((step - 1) as WizardStep)
      return
    }
    router.push('/dashboard/properties')
  }

  async function handleNext() {
    if (busy) return
    setApiError(null)

    if (step < 3) {
      const stepErrors = validatePropertyDraftStep(step as 1 | 2, form, spaceConfig)
      if (Object.keys(stepErrors).length > 0) {
        setErrors(stepErrors)
        return
      }
      setErrors({})
      setStep((step + 1) as WizardStep)
      return
    }

    const allErrors = validatePropertyDraft(form, spaceConfig)
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors)
      return
    }

    setBusy('save')
    try {
      const plan = planPropertySave(propertyId, form, spaceConfig)
      const res = await fetch(plan.url, {
        method: plan.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan.body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.data) {
        setApiError(
          typeof json?.error === 'string' && json.error
            ? json.error
            : t(plan.method === 'POST' ? 'errors.createError' : 'errors.saveError'),
        )
        return
      }
      if (plan.method === 'POST') setPropertyId(json.data.id as string)
      setErrors({})
      setStep(4)
    } catch {
      setApiError(t('connectionError'))
    } finally {
      setBusy(null)
    }
  }

  async function handlePublish() {
    if (!propertyId || busy) return
    if (form.hasRooms && rooms.length === 0) {
      setApiError(t('roomsRequiredToPublish'))
      return
    }
    setBusy('publish')
    setApiError(null)
    try {
      const plan = planStatusPatch(propertyId, 'publish')
      const res = await fetch(plan.url, {
        method: plan.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(plan.body),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        setApiError(
          typeof json?.error === 'string' && json.error ? json.error : t('publishError'),
        )
        return
      }
      router.push(`/dashboard/properties/${propertyId}`)
      router.refresh()
    } catch {
      setApiError(t('connectionError'))
    } finally {
      setBusy(null)
    }
  }

  const stepLabels: [string, string, string, string] = [
    t('stepEssentials'),
    t('stepSpaceLocation'),
    t('stepPriceRules'),
    t('stepReview'),
  ]
  const subtitle = step === 1
    ? t('step1Subtitle')
    : step === 2
      ? t('step2Subtitle')
      : step === 3
        ? t('step3Subtitle')
        : t('step4Subtitle')
  const publishBlocked = step === 4 && form.hasRooms && rooms.length === 0

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-48 min-w-0 lg:pb-28">
      <div className="flex items-start gap-3 min-w-0">
        <Link
          href="/dashboard/properties"
          aria-label={tCommon('back')}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-text-muted transition-colors hover:bg-wash hover:text-text-main"
        >
          <ArrowLeft aria-hidden="true" size={18} />
        </Link>
        <div className="min-w-0 pt-0.5">
          <h1 className="font-display text-2xl text-text-main break-words sm:text-3xl">
            {t('mainTitle')}
          </h1>
          <p className="mt-1 text-sm text-text-muted break-words">{subtitle}</p>
        </div>
      </div>

      <StepIndicator
        current={step}
        labels={stepLabels}
        counterLabel={t('stepCounter', { current: step, total: 4 })}
      />

      <form
        className="min-w-0"
        onSubmit={(event) => {
          event.preventDefault()
          if (step < 4) void handleNext()
        }}
      >
        {step === 1 && (
          <StepEssentials
            form={form}
            errors={errors}
            setField={setField}
            setSlugManual={setSlugManual}
            slugLocked={Boolean(propertyId)}
          />
        )}
        {step === 2 && (
          <StepSpaceLocation
            form={form}
            errors={errors}
            setField={setField}
            spaceConfig={spaceConfig}
            setSpaceConfig={setSpaceConfig}
            hasRoomsLocked={Boolean(propertyId)}
          />
        )}
        {step === 3 && (
          <StepPriceRules form={form} errors={errors} setField={setField} />
        )}
        {step === 4 && propertyId && (
          <StepReview
            form={form}
            rooms={rooms}
            setRooms={setRooms}
            propertyId={propertyId}
          />
        )}
      </form>

      <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] left-0 right-0 z-20 border-t border-line bg-surface px-3 py-2.5 sm:px-6 sm:py-3 lg:bottom-0 lg:left-64 lg:right-0 lg:bg-surface/90 lg:px-8 lg:py-4 lg:backdrop-blur-md">
        <div className="mx-auto max-w-3xl space-y-2">
          {apiError && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-400 break-words"
            >
              {apiError}
            </p>
          )}

          {step < 4 ? (
            <div className="flex flex-nowrap items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={handleBack}
                disabled={busy !== null}
                aria-label={tCommon('back')}
                title={tCommon('back')}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-text-main transition-colors hover:bg-wash disabled:opacity-50"
              >
                <ArrowLeft aria-hidden="true" size={18} />
              </button>

              <button
                type="button"
                onClick={() => void handleNext()}
                disabled={busy !== null}
                className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2.5 text-sm font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-60 sm:px-5"
              >
                {busy === 'save' ? (
                  <>
                    <Loader2 aria-hidden="true" size={16} className="shrink-0 animate-spin" />
                    <span className="truncate">{t('saving')}</span>
                  </>
                ) : (
                  <>
                    <span className="truncate">
                      {step === 3 ? t('reviewProperty') : t('continue')}
                    </span>
                    <ArrowRight aria-hidden="true" size={16} className="shrink-0" />
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-nowrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleBack}
                  disabled={busy !== null}
                  aria-label={tCommon('back')}
                  title={tCommon('back')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-text-main transition-colors hover:bg-wash disabled:opacity-50"
                >
                  <ArrowLeft aria-hidden="true" size={18} />
                </button>

                {propertyId && (
                  <Link
                    href={`/dashboard/properties/${propertyId}`}
                    className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-xl border border-line px-3 py-2.5 text-sm font-medium text-text-main transition-colors hover:bg-wash"
                  >
                    <span className="truncate">{t('finishLater')}</span>
                  </Link>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handlePublish()}
                disabled={busy !== null || publishBlocked}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-60"
              >
                {busy === 'publish' ? (
                  <>
                    <Loader2 aria-hidden="true" size={16} className="shrink-0 animate-spin" />
                    <span className="truncate">{t('publishing')}</span>
                  </>
                ) : (
                  <>
                    <Send aria-hidden="true" size={16} className="shrink-0" />
                    <span className="truncate">{t('publish')}</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
