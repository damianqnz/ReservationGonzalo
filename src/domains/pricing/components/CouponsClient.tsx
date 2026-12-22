'use client'

import { useState } from 'react'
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
  PERCENTAGE: 'bg-blue-500/15 text-blue-400',
  FIXED_AMOUNT: 'bg-purple-500/15 text-purple-400',
  FIRST_BOOKING: 'bg-amber-500/15 text-amber-400',
  MULTIPLE_USE: 'bg-teal-500/15 text-teal-400',
}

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-6 border-b border-line">
          <h2 className="text-[17px] font-bold text-text-main">{t('createTitle')}</h2>
          <button onClick={onClose} aria-label={tCommon('close')} className="text-text-muted hover:text-text-main transition-colors">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Code */}
          <div>
            <label htmlFor="couponsclient-1" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
              {t('codeLabel')}
            </label>
            <input id="couponsclient-1"
              type="text"
              value={form.code}
              onChange={(e) => set('code', e.target.value.toUpperCase())}
              placeholder={t('codePlaceholder')}
              required
              className="w-full h-10 px-3 rounded-lg border border-line text-[14px] font-mono focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
            />
          </div>

          {/* Type */}
          <div>
            <label htmlFor="couponsclient-2" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
              {t('typeLabel')}
            </label>
            <select id="couponsclient-2"
              value={form.type}
              onChange={(e) => set('type', e.target.value as CouponType)}
              className="w-full h-10 px-3 rounded-lg border border-line text-[14px] bg-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
            >
              <option value="PERCENTAGE">{t('typeOptionPercentage')}</option>
              <option value="FIXED_AMOUNT">{t('typeOptionFixed')}</option>
              <option value="FIRST_BOOKING">{t('typeOptionFirst')}</option>
              <option value="MULTIPLE_USE">{t('typeOptionMultiple')}</option>
            </select>
          </div>

          {/* Discount value */}
          <div>
            <label htmlFor="couponsclient-3" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
              {t('discountValueLabel')}
              {(form.type === 'PERCENTAGE' || form.type === 'FIRST_BOOKING') && t('discountValuePercentSuffix')}
              {form.type === 'FIXED_AMOUNT' && t('discountValueEuroSuffix')}
              {form.type === 'MULTIPLE_USE' && t('discountValueMultipleSuffix')}
            </label>
            <input id="couponsclient-3"
              type="number"
              value={form.discountValue}
              onChange={(e) => set('discountValue', e.target.value)}
              placeholder={t('discountPlaceholder')}
              required
              min="0.01"
              step="0.01"
              className="w-full h-10 px-3 rounded-lg border border-line text-[14px] focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="couponsclient-4" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
              {t('descriptionLabel')}
            </label>
            <input id="couponsclient-4"
              type="text"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder={t('descriptionPlaceholder')}
              maxLength={200}
              className="w-full h-10 px-3 rounded-lg border border-line text-[14px] focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
            />
          </div>

          {/* Optional fields row */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="couponsclient-5" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
                {t('maxUsesLabel')}
              </label>
              <input id="couponsclient-5"
                type="number"
                value={form.maxUses}
                onChange={(e) => set('maxUses', e.target.value)}
                placeholder={t('unlimitedPlaceholder')}
                min="1"
                step="1"
                className="w-full h-10 px-3 rounded-lg border border-line text-[14px] focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              />
            </div>
            <div>
              <label htmlFor="couponsclient-6" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
                {t('minNightsLabel')}
              </label>
              <input id="couponsclient-6"
                type="number"
                value={form.minNights}
                onChange={(e) => set('minNights', e.target.value)}
                placeholder={t('noMinPlaceholder')}
                min="1"
                step="1"
                className="w-full h-10 px-3 rounded-lg border border-line text-[14px] focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="couponsclient-7" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
                {t('minOrderLabel')}
              </label>
              <input id="couponsclient-7"
                type="number"
                value={form.minOrderAmount}
                onChange={(e) => set('minOrderAmount', e.target.value)}
                placeholder={t('noMinPlaceholder')}
                min="0.01"
                step="0.01"
                className="w-full h-10 px-3 rounded-lg border border-line text-[14px] focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              />
            </div>
            <div>
              <label htmlFor="couponsclient-8" className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1 block">
                {t('expiresLabel')}
              </label>
              <input id="couponsclient-8"
                type="date"
                value={form.expiresAt}
                onChange={(e) => set('expiresAt', e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-line text-[14px] bg-surface focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              />
            </div>
          </div>

          {/* error box removed — replaced by sileo */}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 rounded-xl border border-line text-[14px] font-semibold text-text-main hover:bg-wash transition"
            >
              {tCommon('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 h-11 rounded-xl bg-primary text-background text-[14px] font-bold hover:bg-primary/90 transition disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving ? (
                <span className="w-4 h-4 border-2 border-line-strong border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <Check size={16} />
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
    <div className="min-h-screen bg-wash p-8">
      {/* Header */}
      <div className="flex items-start justify-between mb-8">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Tag size={22} className="text-primary" />
            <h1 className="text-[24px] font-bold text-text-main">{t('title')}</h1>
          </div>
          <p className="text-[14px] text-text-muted">{t('subtitle')}</p>
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex items-center gap-2 h-10 px-4 rounded-xl bg-primary text-background text-[14px] font-semibold hover:bg-primary/90 transition shadow-sm"
        >
          <Plus size={16} />
          {t('create')}
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div className="bg-surface rounded-xl border border-line p-4">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1">{t('statTotal')}</p>
          <p className="text-[28px] font-bold text-text-main">{stats.total}</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-4">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1">{t('statActive')}</p>
          <p className="text-[28px] font-bold text-emerald-400">{stats.active}</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-4">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-text-muted mb-1">{t('statDiscount')}</p>
          <p className="text-[28px] font-bold text-primary">{formatCurrency(stats.totalDiscount, locale)}</p>
        </div>
      </div>

      {/* Table */}
      <div className="bg-surface rounded-2xl border border-line overflow-hidden shadow-sm">
        {coupons.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Tag size={40} className="text-text-muted mb-3" />
            <p className="text-[15px] font-medium text-text-muted">{t('emptyTitle')}</p>
            <p className="text-[13px] text-text-muted mt-1">{t('emptySubtitle')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line bg-wash">
                  <th className="text-left px-5 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thCode')}</th>
                  <th className="text-left px-4 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thType')}</th>
                  <th className="text-left px-4 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thDiscount')}</th>
                  <th className="text-left px-4 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thUses')}</th>
                  <th className="text-left px-4 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thTotalDiscount')}</th>
                  <th className="text-left px-4 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thExpires')}</th>
                  <th className="text-left px-4 py-3 font-semibold text-text-muted uppercase tracking-wider text-[11px]">{t('thStatus')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {coupons.map((c) => {
                  const isExpired = c.expiresAt ? new Date(c.expiresAt) < new Date() : false
                  const isExhausted = c.maxUses !== null && c.currentUses >= c.maxUses
                  return (
                    <tr key={c.id} className="hover:bg-wash transition-colors">
                      {/* Code */}
                      <td className="px-5 py-4">
                        <span className="font-mono font-bold text-text-main tracking-wide">{c.code}</span>
                        {c.description && (
                          <p className="text-[11px] text-text-muted mt-0.5 truncate max-w-[160px]">{c.description}</p>
                        )}
                      </td>

                      {/* Type */}
                      <td className="px-4 py-4">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${TYPE_COLORS[c.type]}`}>
                          {t(TYPE_LABEL_KEY[c.type])}
                        </span>
                      </td>

                      {/* Discount */}
                      <td className="px-4 py-4 font-semibold text-text-main">
                        {formatDiscount(c.type, c.discountValue)}
                      </td>

                      {/* Uses */}
                      <td className="px-4 py-4 text-text-main">
                        {c.currentUses}
                        {c.maxUses !== null && (
                          <span className="text-text-muted"> / {c.maxUses}</span>
                        )}
                      </td>

                      {/* Total discount */}
                      <td className="px-4 py-4 text-text-main">
                        {formatCurrency(c.totalDiscount, locale)}
                      </td>

                      {/* Expires */}
                      <td className="px-4 py-4">
                        {c.expiresAt ? (
                          <span className={isExpired ? 'text-red-400 font-medium' : 'text-text-main'}>
                            {formatDate(c.expiresAt, locale)}
                          </span>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>

                      {/* Status toggle */}
                      <td className="px-4 py-4">
                        <div className="flex items-center gap-2">
                          <ToggleSwitch
                            label={c.code}
                            hideLabel
                            checked={c.isActive}
                            disabled={toggling === c.id}
                            onChange={(value) => { void handleToggle(c.id, value) }}
                          />
                          {(isExpired || isExhausted) && (
                            <span className="text-[10px] font-semibold text-red-400 uppercase">
                              {isExpired ? t('expired') : t('exhausted')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Delete */}
                      <td className="px-4 py-4">
                        <button
                          onClick={() => handleDelete(c.id, c.code)}
                          disabled={deleting === c.id}
                          className="text-text-muted hover:text-red-400 transition-colors disabled:opacity-50"
                          title={t('deleteCoupon')}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create modal */}
      {showModal && (
        <CreateModal onClose={() => setShowModal(false)} onCreated={handleCreated} />
      )}
    </div>
  )
}
