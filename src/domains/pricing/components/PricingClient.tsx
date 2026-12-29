'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'
import { sileo } from 'sileo'
import { assertOk, errorMessage } from '@/shared/lib/feedback'

// ─── Types ────────────────────────────────────────────────────────────────────

interface Room { id: string; name: string }

interface SeasonalPrice {
  id: string
  name: string
  startDate: string   // YYYY-MM-DD
  endDate: string     // YYYY-MM-DD
  pricePerNight: number
  minNights: number | null
  roomId: string | null
}

interface PricingRule {
  id: string
  type: 'WEEKEND_MARKUP' | 'LONG_STAY_DISCOUNT' | 'MINIMUM_PRICE'
  value: number
  isPercentage: boolean
}

interface PriceBreakdown {
  nights: number
  baseSubtotal: number
  weekendNights: number
  weekendMarkup: number
  subtotal: number
  longStayDiscount: number
  totalPrice: number
  pricePerNight: number
}

interface Props {
  propertyId: string
  propertyTitle: string
  basePrice: number
  initialRooms: Room[]
  initialSeasonalPrices: SeasonalPrice[]
  initialPricingRules: PricingRule[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string, locale: string) {
  return new Date(iso + 'T00:00:00Z').toLocaleDateString(locale, {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
  })
}

function fmtCurrency(n: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(n)
}

const RULE_META = {
  WEEKEND_MARKUP:     { labelKey: 'ruleWeekendLabel', hintKey: 'ruleWeekendHint' },
  LONG_STAY_DISCOUNT: { labelKey: 'ruleLongStayLabel', hintKey: 'ruleLongStayHint' },
  MINIMUM_PRICE:      { labelKey: 'ruleMinPriceLabel', hintKey: 'ruleMinPriceHint' },
} as const

// ─── Seasonal Price Form ───────────────────────────────────────────────────────

type SeasonalForm = {
  name: string; startDate: string; endDate: string
  pricePerNight: string; minNights: string; roomId: string
}

/** The API serialises @db.Date columns as full ISO timestamps; inputs and labels need YYYY-MM-DD. */
function toDay(season: SeasonalPrice): SeasonalPrice {
  return { ...season, startDate: season.startDate.slice(0, 10), endDate: season.endDate.slice(0, 10) }
}

const EMPTY_SEASONAL: SeasonalForm = {
  name: '', startDate: '', endDate: '', pricePerNight: '', minNights: '', roomId: '',
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function PricingClient({
  propertyId, propertyTitle, basePrice,
  initialRooms, initialSeasonalPrices, initialPricingRules,
}: Props) {
  const t = useTranslations('Dashboard.pricing')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()

  // ── State ──────────────────────────────────────────────────────────────────
  const [seasonalPrices, setSeasonalPrices] = useState<SeasonalPrice[]>(initialSeasonalPrices)
  const [pricingRules, setPricingRules] = useState<PricingRule[]>(initialPricingRules)
  const [rooms] = useState<Room[]>(initialRooms)

  // Seasonal form
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<SeasonalForm>(EMPTY_SEASONAL)
  const [formLoading, setFormLoading] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Rule editing
  const [ruleValues, setRuleValues] = useState<Record<string, { value: string; isPercentage: boolean }>>(() => {
    const init: Record<string, { value: string; isPercentage: boolean }> = {}
    for (const rule of initialPricingRules) {
      init[rule.type] = { value: String(rule.value), isPercentage: rule.isPercentage }
    }
    return init
  })
  const [ruleLoading, setRuleLoading] = useState<string | null>(null)
  const [ruleError, setRuleError] = useState<string | null>(null)

  // Simulator
  const [simCheckIn, setSimCheckIn] = useState('')
  const [simCheckOut, setSimCheckOut] = useState('')
  const [simRoomId, setSimRoomId] = useState('')
  const [simLoading, setSimLoading] = useState(false)
  const [simResult, setSimResult] = useState<PriceBreakdown | null>(null)
  const [simError, setSimError] = useState<string | null>(null)

  // ── Seasonal price CRUD ────────────────────────────────────────────────────

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_SEASONAL)
    setFormError(null)
    setShowForm(true)
  }

  function openEdit(s: SeasonalPrice) {
    setEditingId(s.id)
    setForm({
      name: s.name,
      startDate: s.startDate,
      endDate: s.endDate,
      pricePerNight: String(s.pricePerNight),
      minNights: s.minNights ? String(s.minNights) : '',
      roomId: s.roomId ?? '',
    })
    setFormError(null)
    setShowForm(true)
  }

  function closeForm() {
    setShowForm(false)
    setEditingId(null)
    setFormError(null)
  }

  async function handleSeasonalSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormLoading(true)
    setFormError(null)

    const payload = {
      kind: 'seasonal',
      name: form.name,
      startDate: form.startDate,
      endDate: form.endDate,
      pricePerNight: parseFloat(form.pricePerNight),
      // On edit, null clears a previously saved value; on create, the field is omitted
      minNights: form.minNights ? parseInt(form.minNights) : editingId ? null : undefined,
      roomId: form.roomId || (editingId ? null : undefined),
    }

    try {
      const isEdit = Boolean(editingId)
      const url = isEdit
        ? `/api/properties/${propertyId}/pricing/${editingId}`
        : `/api/properties/${propertyId}/pricing`
      const method = isEdit ? 'PATCH' : 'POST'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()

      if (!res.ok) {
        setFormError(
          res.status === 409 ? t('errors.overlap')
            : typeof json.error === 'string' ? json.error : t('errors.saveSeason'),
        )
        return
      }

      if (isEdit) {
        setSeasonalPrices((prev) => prev.map((s) => (s.id === editingId ? toDay(json.data) : s)))
      } else {
        setSeasonalPrices((prev) => [...prev, toDay(json.data)])
      }
      closeForm()
    } catch {
      setFormError(t('errors.connection'))
    } finally {
      setFormLoading(false)
    }
  }

  async function handleSeasonalDelete(id: string) {
    if (!confirm(t('errors.deleteConfirm'))) return
    try {
      const res = await fetch(`/api/properties/${propertyId}/pricing/${id}?kind=seasonal`, {
        method: 'DELETE',
      })
      await assertOk(res, t('errors.deleteSeason'))
      setSeasonalPrices((prev) => prev.filter((s) => s.id !== id))
    } catch (err) {
      // No optimistic removal: the season stays listed when the server refused
      sileo.error({
        title: t('errors.deleteSeason'),
        description: errorMessage(err, t('errors.connection')),
      })
    }
  }

  // ── Pricing rules ──────────────────────────────────────────────────────────

  function getRuleValue(type: string) {
    return ruleValues[type] ?? { value: '', isPercentage: true }
  }

  function isRuleActive(type: string) {
    return pricingRules.some((r) => r.type === type)
  }

  async function handleRuleToggle(type: PricingRule['type']) {
    if (isRuleActive(type)) {
      // Delete rule
      const rule = pricingRules.find((r) => r.type === type)
      if (!rule) return
      setRuleLoading(type)
      try {
        const res = await fetch(`/api/properties/${propertyId}/pricing/${rule.id}?kind=rule`, {
          method: 'DELETE',
        })
        await assertOk(res, t('errors.deleteRule'))
        setPricingRules((prev) => prev.filter((r) => r.type !== type))
        setRuleValues((prev) => { const n = { ...prev }; delete n[type]; return n })
      } catch (err) {
        // The rule stays active when the server refused
        sileo.error({
          title: t('errors.deleteRule'),
          description: errorMessage(err, t('errors.connection')),
        })
      }
      setRuleLoading(null)
    } else {
      // Activate with default values
      setRuleValues((prev) => ({
        ...prev,
        [type]: prev[type] ?? {
          value: type === 'MINIMUM_PRICE' ? '50' : '10',
          isPercentage: type !== 'MINIMUM_PRICE',
        },
      }))
      // Just show the fields — user saves explicitly
    }
  }

  async function handleRuleSave(type: PricingRule['type']) {
    const rv = ruleValues[type]
    if (!rv) return
    const value = parseFloat(rv.value)
    if (isNaN(value) || value < 0) return

    setRuleLoading(type)
    setRuleError(null)
    try {
      const res = await fetch(`/api/properties/${propertyId}/pricing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'rule',
          type,
          value,
          isPercentage: type === 'MINIMUM_PRICE' ? false : rv.isPercentage,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setRuleError(typeof json.error === 'string' ? json.error : t('errors.saveRule'))
      } else {
        setPricingRules((prev) => {
          const without = prev.filter((r) => r.type !== type)
          return [...without, json.data]
        })
      }
    } catch {
      setRuleError(t('errors.connection'))
    }
    setRuleLoading(null)
  }

  // ── Simulator ──────────────────────────────────────────────────────────────

  async function handleSimulate(e: React.FormEvent) {
    e.preventDefault()
    if (!simCheckIn || !simCheckOut) return
    setSimLoading(true)
    setSimError(null)
    setSimResult(null)
    try {
      const params = new URLSearchParams({ propertyId, checkIn: simCheckIn, checkOut: simCheckOut })
      if (simRoomId) params.set('roomId', simRoomId)
      const res = await fetch(`/api/pricing?${params.toString()}`)
      const json = await res.json()
      if (!res.ok || !json.data) {
        setSimError(typeof json.error === 'string' ? json.error : t('errors.simulator'))
      } else {
        setSimResult(json.data)
      }
    } catch {
      setSimError(t('errors.connection'))
    }
    setSimLoading(false)
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-8 max-w-3xl min-w-0">
      {/* Header */}
      <div className="flex items-center gap-4 min-w-0">
        <Link
          href="/dashboard/properties"
          aria-label={tCommon('back')}
          className="p-2 shrink-0 rounded-lg hover:bg-wash transition-colors text-text-muted hover:text-text-main"
        >
          <span className="material-symbols-outlined text-lg">arrow_back</span>
        </Link>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-0.5 break-words">
            {propertyTitle}
          </p>
          <h2 className="text-2xl font-extrabold text-text-main tracking-tight break-words">{t('title')}</h2>
          <p className="text-text-muted text-sm mt-0.5">
            {t('basePrice', { price: fmtCurrency(basePrice, locale) })}
          </p>
        </div>
      </div>

      {/* ── Section 1: Seasonal Prices ───────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-text-main">{t('seasonalTitle')}</h3>
            <p className="text-xs text-text-muted mt-0.5">
              {t('seasonalSubtitle')}
            </p>
          </div>
          {!showForm && (
            <button
              onClick={openCreate}
              className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-primary border border-primary/30 rounded-lg px-4 py-2 hover:bg-primary/5 transition-colors"
            >
              <span className="material-symbols-outlined text-sm">add</span>
              {t('addSeasonal')}
            </button>
          )}
        </div>

        {/* Form */}
        {showForm && (
          <form
            onSubmit={handleSeasonalSubmit}
            className="border border-line rounded-xl p-4 sm:p-5 space-y-4 bg-wash min-w-0"
          >
            <h4 className="text-sm font-bold text-text-main">
              {editingId ? t('editSeasonal') : t('newSeasonal')}
            </h4>

            <div>
              <label htmlFor="pricingclient-1" className="block text-xs font-semibold text-text-main mb-1">
                {t('nameLabel')} <span className="text-red-400">*</span>
              </label>
              <input id="pricingclient-1"
                required
                type="text"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder={t('namePlaceholder')}
                className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
              <div>
                <label htmlFor="pricingclient-2" className="block text-xs font-semibold text-text-main mb-1">
                  {t('startDate')} <span className="text-red-400">*</span>
                </label>
                <input id="pricingclient-2"
                  required
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))}
                  className="appearance-none block min-h-10 [&::-webkit-date-and-time-value]:text-left w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor="pricingclient-3" className="block text-xs font-semibold text-text-main mb-1">
                  {t('endDate')} <span className="text-red-400">*</span>
                </label>
                <input id="pricingclient-3"
                  required
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))}
                  className="appearance-none block min-h-10 [&::-webkit-date-and-time-value]:text-left w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
                <p className="text-xs text-text-muted mt-1">{t('endDateHint')}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
              <div>
                <label htmlFor="pricingclient-4" className="block text-xs font-semibold text-text-main mb-1">
                  {t('pricePerNight')} <span className="text-red-400">*</span>
                </label>
                <input id="pricingclient-4"
                  required
                  type="number"
                  min={0}
                  step={0.01}
                  value={form.pricePerNight}
                  onChange={(e) => setForm((p) => ({ ...p, pricePerNight: e.target.value }))}
                  className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor="pricingclient-5" className="block text-xs font-semibold text-text-main mb-1">
                  {t('minNights')}
                </label>
                <input id="pricingclient-5"
                  type="number"
                  min={1}
                  value={form.minNights}
                  onChange={(e) => setForm((p) => ({ ...p, minNights: e.target.value }))}
                  className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                />
                <p className="text-xs text-text-muted mt-1">{t('minNightsHint')}</p>
              </div>
            </div>

            {rooms.length > 0 && (
              <div>
                <label htmlFor="pricingclient-6" className="block text-xs font-semibold text-text-main mb-1">
                  {t('applyTo')}
                </label>
                <select id="pricingclient-6"
                  value={form.roomId}
                  onChange={(e) => setForm((p) => ({ ...p, roomId: e.target.value }))}
                  className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary bg-surface"
                >
                  <option value="">{t('entireProperty')}</option>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
            )}

            {formError && (
              <p className="text-xs text-red-400">{formError}</p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={formLoading}
                className="w-full sm:w-auto bg-primary text-background px-6 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition disabled:opacity-50"
              >
                {formLoading ? t('saving') : editingId ? t('saveChanges') : t('createSeasonal')}
              </button>
              <button
                type="button"
                onClick={closeForm}
                className="px-4 py-2 rounded-lg text-sm font-semibold text-text-main border border-line hover:bg-wash transition"
              >
                {tCommon('cancel')}
              </button>
            </div>
          </form>
        )}

        {/* List */}
        {seasonalPrices.length === 0 ? (
          <p className="text-sm text-text-muted text-center py-4">
            {t('emptySeasonal')}
          </p>
        ) : (
          <div className="divide-y divide-line">
            {seasonalPrices.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="basis-full sm:basis-auto flex-1 min-w-0">
                  <p className="text-sm font-semibold text-text-main truncate">{s.name}</p>
                  <p className="text-xs text-text-muted mt-0.5">
                    {fmtDate(s.startDate, locale)} — {fmtDate(s.endDate, locale)}
                    {s.minNights ? t('minNightsSuffix', { count: s.minNights }) : ''}
                    {s.roomId ? t('roomSuffix', { name: rooms.find((r) => r.id === s.roomId)?.name ?? t('roomFallback') }) : t('propertySuffix')}
                  </p>
                </div>
                <p className="text-sm font-bold text-text-main shrink-0">
                  {t('perNight', { price: fmtCurrency(s.pricePerNight, locale) })}
                </p>
                <div className="flex items-center gap-1 shrink-0 ml-auto sm:ml-0">
                  <button
                    onClick={() => openEdit(s)}
                    className="p-1.5 rounded-lg hover:bg-wash transition text-text-muted hover:text-text-main"
                    title={tCommon('edit')}
                  >
                    <span className="material-symbols-outlined text-sm">edit</span>
                  </button>
                  <button
                    onClick={() => handleSeasonalDelete(s.id)}
                    className="p-1.5 rounded-lg hover:bg-red-500/10 transition text-text-muted hover:text-red-400"
                    title={tCommon('delete')}
                  >
                    <span className="material-symbols-outlined text-sm">delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Section 2: Pricing Rules ─────────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-5 min-w-0">
        <div>
          <h3 className="text-base font-bold text-text-main">{t('rulesTitle')}</h3>
          <p className="text-xs text-text-muted mt-0.5">
            {t('rulesSubtitle')}
          </p>
        </div>

        {ruleError && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {ruleError}
          </p>
        )}

        <div className="space-y-4">
          {(['WEEKEND_MARKUP', 'LONG_STAY_DISCOUNT', 'MINIMUM_PRICE'] as const).map((type) => {
            const meta = RULE_META[type]
            const active = isRuleActive(type)
            const rv = getRuleValue(type)
            const showFields = active || ruleValues[type] !== undefined
            const isMin = type === 'MINIMUM_PRICE'

            return (
              <div
                key={type}
                className={`border rounded-xl p-4 transition-colors ${active ? 'border-primary/30 bg-red-500/10' : 'border-line'}`}
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-text-main break-words">{t(meta.labelKey)}</p>
                    <p className="text-xs text-text-muted mt-0.5">{t(meta.hintKey)}</p>
                  </div>
                  {/* Toggle */}
                  <ToggleSwitch
                    label={t(meta.labelKey)}
                    hideLabel
                    checked={active}
                    disabled={ruleLoading === type}
                    onChange={() => { void handleRuleToggle(type) }}
                  />
                </div>

                {showFields && (
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-0">
                      <label htmlFor={`rule-value-${type}`} className="block text-xs font-semibold text-text-main mb-1">
                        {isMin ? t('minValueLabel') : rv.isPercentage ? t('percentageLabel') : t('fixedValueLabel')}
                      </label>
                      <input
                        id={`rule-value-${type}`}
                        type="number"
                        min={0}
                        step={isMin ? 1 : 0.1}
                        value={rv.value}
                        onChange={(e) =>
                          setRuleValues((prev) => ({
                            ...prev,
                            [type]: { ...prev[type], value: e.target.value },
                          }))
                        }
                        className="w-full min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                      />
                    </div>

                    {!isMin && (
                      <div className="flex items-center gap-2 pb-0.5">
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={rv.isPercentage}
                            onChange={(e) =>
                              setRuleValues((prev) => ({
                                ...prev,
                                [type]: { ...prev[type], isPercentage: e.target.checked },
                              }))
                            }
                            className="accent-primary w-4 h-4"
                          />
                          <span className="text-xs text-text-main">%</span>
                        </label>
                      </div>
                    )}

                    <button
                      onClick={() => handleRuleSave(type)}
                      disabled={ruleLoading === type}
                      className="shrink-0 bg-primary text-background px-4 py-2 rounded-lg text-xs font-semibold hover:opacity-90 transition disabled:opacity-50"
                    >
                      {ruleLoading === type ? '…' : tCommon('save')}
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* ── Section 3: Price Simulator ───────────────────────────────────── */}
      <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-5 min-w-0">
        <div>
          <h3 className="text-base font-bold text-text-main">{t('simTitle')}</h3>
          <p className="text-xs text-text-muted mt-0.5">
            {t('simSubtitle')}
          </p>
        </div>

        <form onSubmit={handleSimulate} className="flex flex-col items-stretch gap-4 sm:flex-row sm:flex-wrap sm:items-end">
          {rooms.length > 0 && (
            <div className="min-w-0">
              <label htmlFor="pricingclient-sim-room" className="block text-xs font-semibold text-text-main mb-1">{t('applyTo')}</label>
              <select
                id="pricingclient-sim-room"
                value={simRoomId}
                onChange={(e) => { setSimRoomId(e.target.value); setSimResult(null) }}
                className="w-full sm:w-auto min-w-0 max-w-full min-h-10 border border-line rounded-lg px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
              >
                <option value="">{t('entireProperty')}</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          )}
          <div className="min-w-0">
            <label htmlFor="pricingclient-7" className="block text-xs font-semibold text-text-main mb-1">{t('checkIn')}</label>
            <input id="pricingclient-7"
              required
              type="date"
              value={simCheckIn}
              onChange={(e) => { setSimCheckIn(e.target.value); setSimResult(null) }}
              className="appearance-none block min-h-10 [&::-webkit-date-and-time-value]:text-left w-full sm:w-44 min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="pricingclient-8" className="block text-xs font-semibold text-text-main mb-1">{t('checkOut')}</label>
            <input id="pricingclient-8"
              required
              type="date"
              value={simCheckOut}
              onChange={(e) => { setSimCheckOut(e.target.value); setSimResult(null) }}
              min={simCheckIn}
              className="appearance-none block min-h-10 [&::-webkit-date-and-time-value]:text-left w-full sm:w-44 min-w-0 max-w-full border border-line rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </div>
          <button
            type="submit"
            disabled={simLoading}
            className="w-full sm:w-auto bg-primary text-background px-6 py-2 rounded-lg text-sm font-semibold hover:opacity-90 transition disabled:opacity-50"
          >
            {simLoading ? t('calculating') : t('calculate')}
          </button>
        </form>

        {simError && (
          <p className="text-xs text-red-400">{simError}</p>
        )}

        {simResult && (
          <div className="border border-line rounded-xl p-5 space-y-2.5 bg-wash">
            <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted mb-3">
              {t('breakdownTitle', { nights: t('nightsCount', { count: simResult.nights }) })}
            </h4>

            <div className="flex justify-between gap-3 text-sm text-text-main">
              <span className="min-w-0 break-words">
                {t('nightsLine', { price: fmtCurrency(simResult.baseSubtotal / simResult.nights, locale), nights: t('nightsCount', { count: simResult.nights }) })}
              </span>
              <span className="shrink-0">{fmtCurrency(simResult.baseSubtotal, locale)}</span>
            </div>

            {simResult.weekendMarkup > 0 && (
              <div className="flex justify-between gap-3 text-sm text-text-main">
                <span className="min-w-0 break-words">{t('weekendLine', { nights: t('nightsCount', { count: simResult.weekendNights }) })}</span>
                <span className="shrink-0">+{fmtCurrency(simResult.weekendMarkup, locale)}</span>
              </div>
            )}

            {simResult.longStayDiscount > 0 && (
              <div className="flex justify-between gap-3 text-sm text-green-400">
                <span className="min-w-0 break-words">{t('longStayLine')}</span>
                <span className="shrink-0">−{fmtCurrency(simResult.longStayDiscount, locale)}</span>
              </div>
            )}

            <div className="border-t border-line pt-2.5 flex justify-between gap-3">
              <span className="text-sm font-bold text-text-main min-w-0 break-words">
                {t('totalAccommodation')}
              </span>
              <span className="text-sm font-bold text-text-main shrink-0">
                {fmtCurrency(simResult.totalPrice, locale)}
              </span>
            </div>

            <p className="text-xs text-text-muted">
              {t('averageLine', { price: fmtCurrency(simResult.pricePerNight, locale) })}
              {t('cleaningNote')}
            </p>
          </div>
        )}
      </section>
    </div>
  )
}
