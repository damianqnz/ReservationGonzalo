'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Tag, Plus, Trash2, X, Check } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'
import { sileo } from 'sileo'
import { assertOk, errorMessage } from '@/shared/lib/feedback'

// ─── Types ────────────────────────────────────────────────────────────────────

type CouponType = 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FIRST_BOOKING' | 'MULTIPLE_USE'

interface Coupon {
  id: string
  code: string
  type: CouponType
  discountValue: number
  description: string | null
  maxUses: number | null
  minNights: number | null
  minOrderAmount: number | null
  expiresAt: string | null
  isActive: boolean
  currentUses: number
  createdAt: string
  totalDiscount: number
}

interface CreateForm {
  code: string
  type: CouponType
  discountValue: string
  description: string
  maxUses: string
  minNights: string
  minOrderAmount: string
  expiresAt: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const TYPE_LABEL_KEY: Record<CouponType, 'typePercentage' | 'typeFixed' | 'typeFirstBooking' | 'typeMultiple'> = {
  PERCENTAGE: 'typePercentage',
  FIXED_AMOUNT: 'typeFixed',
  FIRST_BOOKING: 'typeFirstBooking',
  MULTIPLE_USE: 'typeMultiple',
}

const TYPE_COLORS: Record<CouponType, string> = {
  PERCENTAGE: 'bg-primary/15 text-primary',
  FIXED_AMOUNT: 'bg-wash-strong text-text-main',
  FIRST_BOOKING: 'bg-emerald-500/10 text-emerald-400',
  MULTIPLE_USE: 'bg-wash text-text-muted',
}

const LABEL_CLASS = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-text-muted'
const FIELD_CLASS =
  'h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-base text-text-main placeholder:text-text-muted transition-[border-color,box-shadow] duration-150 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 sm:text-sm'
const PRIMARY_BUTTON_CLASS =
  'inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-[opacity,transform] duration-150 ease-[var(--ease-out)] hover:opacity-90 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100'

function formatDiscount(type: CouponType, value: number): string {
  if (type === 'FIXED_AMOUNT') return `€${value.toFixed(0)}`
  if (type === 'MULTIPLE_USE') return value < 100 ? `${value}%` : `€${value.toFixed(0)}`
  return `${value}%`
}

function formatCurrency(n: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(n)
}

function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' })
}

const BLANK_FORM: CreateForm = {
  code: '',
  type: 'PERCENTAGE',
  discountValue: '',
  description: '',
  maxUses: '',
  minNights: '',
  minOrderAmount: '',
  expiresAt: '',
}

// ─── Create Modal ─────────────────────────────────────────────────────────────

function CreateModal({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (coupon: Coupon) => void
}) {
  const t = useTranslations('Dashboard.coupons')
  const tCommon = useTranslations('Dashboard.common')
  const [form, setForm] = useState<CreateForm>(BLANK_FORM)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  function set(key: keyof CreateForm, value: string) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)

    const createPromise = async () => {
      const body = {
        code: form.code.trim().toUpperCase(),
        type: form.type,
        discountValue: parseFloat(form.discountValue),
        description: form.description.trim() || undefined,
        maxUses: form.maxUses ? parseInt(form.maxUses) : undefined,
        minNights: form.minNights ? parseInt(form.minNights) : undefined,
        minOrderAmount: form.minOrderAmount ? parseFloat(form.minOrderAmount) : undefined,
        expiresAt: form.expiresAt || undefined,
      }

      const res = await fetch('/api/coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      const json = await res.json() as { data: { coupon: Coupon } | null; error: unknown }

      if (!res.ok || json.error || !json.data) {
        throw new Error(typeof json.error === 'string' ? json.error : t('createErrorFallback'))
      }

      const newCoupon: Coupon = {
        ...json.data.coupon,
        totalDiscount: 0,
        discountValue: Number(json.data.coupon.discountValue),
        minOrderAmount: json.data.coupon.minOrderAmount ? Number(json.data.coupon.minOrderAmount) : null,
      }

      onCreated(newCoupon)
      return newCoupon
    }

    sileo.promise(createPromise(), {
      loading: { title: t('creating') },
      success: {
        title: t('createdTitle'),
        description: t('createdDescription', { code: form.code.toUpperCase() })
      },
      error: (err: unknown) => ({
        title: t('createError'),
        description: err instanceof Error ? err.message : t('tryAgain')
      })
    })
    .finally(() => setSaving(false))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-background/80 p-3 pb-[calc(4rem+env(safe-area-inset-bottom,0px)+0.75rem)] backdrop-blur-sm sm:items-center sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="coupon-create-title"
        className="flex max-h-[calc(100dvh-6rem-env(safe-area-inset-bottom,0px))] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl sm:max-h-[90vh]"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-4 sm:px-6">
          <h2 id="coupon-create-title" className="font-display text-xl text-text-main">
            {t('createTitle')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tCommon('close')}
            className="-mr-1 flex h-10 w-10 items-center justify-center rounded-lg text-text-muted transition-colors duration-150 hover:bg-wash hover:text-text-main active:scale-[0.97] motion-reduce:active:scale-100"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6">
            {/* Code */}
            <div>
              <label htmlFor="couponsclient-1" className={LABEL_CLASS}>
                {t('codeLabel')}
              </label>
              <input
                id="couponsclient-1"
                type="text"
                value={form.code}
                onChange={(e) => set('code', e.target.value.toUpperCase())}
                placeholder={t('codePlaceholder')}
                required
                className={`${FIELD_CLASS} font-mono uppercase`}
              />
            </div>

            {/* Type */}
            <div>
              <label htmlFor="couponsclient-2" className={LABEL_CLASS}>
                {t('typeLabel')}
              </label>
              <select
                id="couponsclient-2"
                value={form.type}
                onChange={(e) => set('type', e.target.value as CouponType)}
                className={`${FIELD_CLASS} [color-scheme:dark]`}
              >
                <option value="PERCENTAGE">{t('typeOptionPercentage')}</option>
                <option value="FIXED_AMOUNT">{t('typeOptionFixed')}</option>
                <option value="FIRST_BOOKING">{t('typeOptionFirst')}</option>
                <option value="MULTIPLE_USE">{t('typeOptionMultiple')}</option>
              </select>
            </div>

            {/* Discount value */}
            <div>
              <label htmlFor="couponsclient-3" className={LABEL_CLASS}>
                {t('discountValueLabel')}
                {(form.type === 'PERCENTAGE' || form.type === 'FIRST_BOOKING') && t('discountValuePercentSuffix')}
                {form.type === 'FIXED_AMOUNT' && t('discountValueEuroSuffix')}
                {form.type === 'MULTIPLE_USE' && t('discountValueMultipleSuffix')}
              </label>
              <input
                id="couponsclient-3"
                type="number"
                inputMode="decimal"
                value={form.discountValue}
                onChange={(e) => set('discountValue', e.target.value)}
                placeholder={t('discountPlaceholder')}
                required
                min="0.01"
                step="0.01"
                className={FIELD_CLASS}
              />
            </div>

            {/* Description */}
            <div>
              <label htmlFor="couponsclient-4" className={LABEL_CLASS}>
                {t('descriptionLabel')}
              </label>
              <input
                id="couponsclient-4"
                type="text"
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                placeholder={t('descriptionPlaceholder')}
                maxLength={200}
                className={FIELD_CLASS}
              />
            </div>

            {/* Optional fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="couponsclient-5" className={LABEL_CLASS}>
                  {t('maxUsesLabel')}
                </label>
                <input
                  id="couponsclient-5"
                  type="number"
                  inputMode="numeric"
                  value={form.maxUses}
                  onChange={(e) => set('maxUses', e.target.value)}
                  placeholder={t('unlimitedPlaceholder')}
                  min="1"
                  step="1"
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="couponsclient-6" className={LABEL_CLASS}>
                  {t('minNightsLabel')}
                </label>
                <input
                  id="couponsclient-6"
                  type="number"
                  inputMode="numeric"
                  value={form.minNights}
                  onChange={(e) => set('minNights', e.target.value)}
                  placeholder={t('noMinPlaceholder')}
                  min="1"
                  step="1"
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="couponsclient-7" className={LABEL_CLASS}>
                  {t('minOrderLabel')}
                </label>
                <input
                  id="couponsclient-7"
                  type="number"
                  inputMode="decimal"
                  value={form.minOrderAmount}
                  onChange={(e) => set('minOrderAmount', e.target.value)}
                  placeholder={t('noMinPlaceholder')}
                  min="0.01"
                  step="0.01"
                  className={FIELD_CLASS}
                />
              </div>
              <div>
                <label htmlFor="couponsclient-8" className={LABEL_CLASS}>
                  {t('expiresLabel')}
                </label>
                <input
                  id="couponsclient-8"
                  type="date"
                  value={form.expiresAt}
                  onChange={(e) => set('expiresAt', e.target.value)}
                  className={`${FIELD_CLASS} [color-scheme:dark]`}
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 gap-3 border-t border-line bg-surface px-4 py-3 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={onClose}
              className="h-11 flex-1 rounded-xl border border-line text-sm font-medium text-text-main transition-colors duration-150 hover:bg-wash active:scale-[0.98] motion-reduce:active:scale-100"
            >
              {tCommon('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`${PRIMARY_BUTTON_CLASS} flex-1`}
            >
              {saving ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-background/30 border-t-background" />
              ) : (
                <>
                  <Check size={16} aria-hidden="true" />
                  {t('create')}
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ─── Main Client Component ─────────────────────────────────────────────────────

interface CouponStats {
  total: number
  active: number
  totalDiscount: number
}

export default function CouponsClient({
  initialCoupons,
  stats,
}: {
  initialCoupons: Coupon[]
  /** Counters over every coupon, not just the page shown. */
  stats: CouponStats
}) {
  const t = useTranslations('Dashboard.coupons')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const router = useRouter()
  const [coupons, setCoupons] = useState<Coupon[]>(initialCoupons)
  // Re-sync when the server sends a new page (navigation or router.refresh())
  const [prevInitial, setPrevInitial] = useState(initialCoupons)
  if (initialCoupons !== prevInitial) {
    setPrevInitial(initialCoupons)
    setCoupons(initialCoupons)
  }
  const [showModal, setShowModal] = useState(false)
  const [toggling, setToggling] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)

  async function handleToggle(id: string, nextActive: boolean) {
    setToggling(id)
    try {
      // Explicit value: a repeated or stale click can never flip it back
      const res = await fetch(`/api/coupons/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive }),
      })
      await assertOk(res, t('toggleErrorFallback'))
      setCoupons((prev) => prev.map((c) => (c.id === id ? { ...c, isActive: nextActive } : c)))
      router.refresh() // update the stat cards
    } catch (err) {
      sileo.error({
        title: t('toggleErrorTitle'),
        description: errorMessage(err, tCommon('error')),
      })
    } finally {
      setToggling(null)
    }
  }

  async function handleDelete(id: string, code: string) {
    if (!confirm(t('deleteConfirm', { code }))) return
    const deletePromise = async () => {
      const res = await fetch(`/api/coupons/${id}`, { method: 'DELETE' })
      const json = await res.json() as { data: unknown; error: string | null }

      if (!res.ok || json.error) {
        throw new Error(json.error ?? t('deleteErrorFallback'))
      }

      setCoupons((prev) => prev.filter((c) => c.id !== id))
      router.refresh()
      return true
    }

    sileo.promise(deletePromise(), {
      loading: { title: t('deleting') },
      success: {
        title: t('deletedTitle'),
        description: t('deletedDescription', { code })
      },
      error: (err: unknown) => ({
        title: t('deleteErrorTitle'),
        description: err instanceof Error ? err.message : t('tryAgain')
      })
    })
    .finally(() => setDeleting(null))
  }

  function handleCreated() {
    setShowModal(false)
    router.refresh() // the new coupon, the page count and the stat cards come from the server
  }

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Tag size={20} className="shrink-0 text-primary" aria-hidden="true" />
            <h1 className="break-words font-display text-2xl text-text-main sm:text-3xl">
              {t('title')}
            </h1>
          </div>
          <p className="mt-1 break-words text-sm text-text-muted sm:text-base">
            {t('subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowModal(true)}
          className={`${PRIMARY_BUTTON_CLASS} w-full shrink-0 sm:w-auto`}
        >
          <Plus size={16} aria-hidden="true" />
          {t('create')}
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
        <div className="min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-4">
          <p className="break-words text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
            {t('statTotal')}
          </p>
          <p className="mt-1 break-words text-lg font-medium text-text-main sm:text-2xl">
            {stats.total}
          </p>
        </div>
        <div className="min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-4">
          <p className="break-words text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
            {t('statActive')}
          </p>
          <p className="mt-1 break-words text-lg font-medium text-emerald-400 sm:text-2xl">
            {stats.active}
          </p>
        </div>
        <div className="col-span-2 sm:col-span-1 min-w-0 rounded-xl border border-line bg-surface p-3 sm:p-4">
          <p className="break-words text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
            {t('statDiscount')}
          </p>
          <p className="mt-1 break-words text-lg font-medium text-primary sm:text-2xl">
            {formatCurrency(stats.totalDiscount, locale)}
          </p>
        </div>
      </div>

      {/* Coupon list */}
      <div className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
        {coupons.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center sm:py-20">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-wash text-text-muted">
              <Tag size={26} aria-hidden="true" />
            </div>
            <p className="break-words text-base font-medium text-text-main">{t('emptyTitle')}</p>
            <p className="mt-1 max-w-sm break-words text-sm text-text-muted">{t('emptySubtitle')}</p>
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className={`${PRIMARY_BUTTON_CLASS} mt-6 px-5`}
            >
              <Plus size={16} aria-hidden="true" />
              {t('create')}
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {coupons.map((c) => {
              const isExpired = c.expiresAt ? new Date(c.expiresAt) < new Date() : false
              const isExhausted = c.maxUses !== null && c.currentUses >= c.maxUses
              return (
                <li key={c.id} className="p-4 transition-colors hover:bg-wash sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-all font-mono text-base font-medium tracking-wide text-text-main">
                          <span className="sr-only">{t('thCode')}: </span>
                          {c.code}
                        </span>
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${TYPE_COLORS[c.type]}`}>
                          <span className="sr-only">{t('thType')}: </span>
                          {t(TYPE_LABEL_KEY[c.type])}
                        </span>
                      </div>
                      {c.description && (
                        <p className="mt-1 break-words text-sm text-text-muted">{c.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id, c.code)}
                      disabled={deleting === c.id}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-muted transition-colors duration-150 hover:bg-wash hover:text-red-400 active:scale-[0.97] disabled:opacity-50 motion-reduce:active:scale-100"
                      title={t('deleteCoupon')}
                      aria-label={t('deleteCoupon')}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
                        {t('thStatus')}
                      </dt>
                      <dd className="mt-1 flex flex-wrap items-center gap-2">
                        <ToggleSwitch
                          label={c.code}
                          hideLabel
                          checked={c.isActive}
                          disabled={toggling === c.id}
                          onChange={(value) => { void handleToggle(c.id, value) }}
                        />
                        {(isExpired || isExhausted) && (
                          <span className="text-[10px] font-medium uppercase text-red-400">
                            {isExpired ? t('expired') : t('exhausted')}
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
                        {t('thDiscount')}
                      </dt>
                      <dd className="mt-1 break-words text-sm font-medium text-text-main">
                        {formatDiscount(c.type, c.discountValue)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
                        {t('thUses')}
                      </dt>
                      <dd className="mt-1 break-words text-sm text-text-main">
                        {c.currentUses}
                        {c.maxUses !== null && (
                          <span className="text-text-muted"> / {c.maxUses}</span>
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
                        {t('thTotalDiscount')}
                      </dt>
                      <dd className="mt-1 break-words text-sm text-text-main">
                        {formatCurrency(c.totalDiscount, locale)}
                      </dd>
                    </div>
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <dt className="text-[10px] font-medium uppercase tracking-wider text-text-muted sm:text-[11px]">
                        {t('thExpires')}
                      </dt>
                      <dd className="mt-1 break-words text-sm">
                        {c.expiresAt ? (
                          <span className={isExpired ? 'font-medium text-red-400' : 'text-text-main'}>
                            {formatDate(c.expiresAt, locale)}
                          </span>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* Create modal */}
      {showModal && (
        <CreateModal onClose={() => setShowModal(false)} onCreated={handleCreated} />
      )}
    </div>
  )
}
