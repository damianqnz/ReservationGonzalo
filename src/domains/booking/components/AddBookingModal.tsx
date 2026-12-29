'use client'

import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { sileo } from 'sileo'
import { useLocale, useTranslations } from 'next-intl'

// ─── Constants ────────────────────────────────────────────────────────────────

const COUNTRY_CODES = ['PT', 'ES', 'FR', 'DE', 'GB', 'IT', 'NL', 'BE', 'CH', 'AT', 'SE', 'NO', 'DK', 'PL', 'US', 'CA', 'BR', 'AU', 'JP', 'CN']

function countryLabel(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PropertyOption {
  id:              string
  title:           string
  hasRooms:        boolean
  pricePerNight:   number
  cleaningFee:     number
  securityDeposit: number
  rooms:           { id: string; name: string; type: string; pricePerNight: number }[]
}

interface Props {
  isOpen:     boolean
  onClose:    () => void
  onCreated:  () => void
  properties: PropertyOption[]
}

interface FormState {
  propertyId:      string
  roomId:          string
  guestName:       string
  guestEmail:      string
  guestPhone:      string
  guestCountry:    string
  adults:          number
  children:        number
  checkIn:         string
  checkOut:        string
  pricePerNight:   number
  cleaningFee:     number
  securityDeposit: number
  paymentStatus:   'PAID' | 'UNPAID'
  guestMessage:    string
  ownerNotes:      string
}

const EMPTY_FORM: FormState = {
  propertyId:      '',
  roomId:          '',
  guestName:       '',
  guestEmail:      '',
  guestPhone:      '',
  guestCountry:    '',
  adults:          1,
  children:        0,
  checkIn:         '',
  checkOut:        '',
  pricePerNight:   0,
  cleaningFee:     0,
  securityDeposit: 0,
  paymentStatus:   'PAID',
  guestMessage:    '',
  ownerNotes:      '',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function todayISO() {
  return new Date().toISOString().split('T')[0]
}

function calcNights(checkIn: string, checkOut: string): number {
  if (!checkIn || !checkOut) return 0
  const diff = new Date(checkOut).getTime() - new Date(checkIn).getTime()
  return Math.max(0, Math.round(diff / (1000 * 60 * 60 * 24)))
}

function fmtCurrency(n: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(n)
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AddBookingModal({ isOpen, onClose, onCreated, properties }: Props) {
  const t = useTranslations('Dashboard.booking')
  const tCommon = useTranslations('Dashboard.common')
  const locale = useLocale()
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [loading,     setLoading]     = useState(false)
  const [availability, setAvailability] = useState<'available' | 'unavailable' | 'unknown'>('unknown')
  const [checking,    setChecking]    = useState(false)

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen)
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen)
    if (isOpen) {
      setForm(EMPTY_FORM)
      setAvailability('unknown')
    }
  }

  const selectedProperty = properties.find((p) => p.id === form.propertyId) ?? null
  const nights           = calcNights(form.checkIn, form.checkOut)
  const total            = form.pricePerNight * nights + form.cleaningFee + form.securityDeposit
  const minCheckOut      = form.checkIn
    ? new Date(new Date(form.checkIn).getTime() + 86400000).toISOString().split('T')[0]
    : todayISO()

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && !loading) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, loading, onClose])

  // Check availability when dates + property are set
  useEffect(() => {
    if (!form.propertyId || !form.checkIn || !form.checkOut || nights <= 0) return

    const target = form.roomId || form.propertyId
    const isRoom = !!form.roomId

    const params = new URLSearchParams({
      ...(isRoom ? { roomId: target } : { propertyId: target }),
      startDate: form.checkIn,
      endDate:   form.checkOut,
    })

    fetch(`/api/availability?${params}`)
      .then((r) => r.json())
      .then((json) => {
        setAvailability(json.data?.available === true ? 'available' : 'unavailable')
      })
      .catch(() => setAvailability('unknown'))
      .finally(() => setChecking(false))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.propertyId, form.roomId, form.checkIn, form.checkOut])

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  function applyFormChange(next: FormState) {
    setForm(next)
    const nextNights = calcNights(next.checkIn, next.checkOut)
    if (!next.propertyId || !next.checkIn || !next.checkOut || nextNights <= 0) {
      setAvailability('unknown')
    } else {
      setChecking(true)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (nights <= 0) { 
      sileo.error({ title: t('addModal.errors.invalidDatesTitle'), description: t('addModal.errors.invalidDatesDesc') })
      return 
    }

    setLoading(true)

    const addPromise = async () => {
      const res = await fetch('/api/reservations/manual', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId:      form.propertyId,
          roomId:          form.roomId   || undefined,
          guestName:       form.guestName,
          guestEmail:      form.guestEmail,
          guestPhone:      form.guestPhone      || undefined,
          guestCountry:    form.guestCountry    || undefined,
          guestCount:      form.adults + form.children,
          adults:          form.adults,
          children:        form.children,
          checkIn:         form.checkIn,
          checkOut:        form.checkOut,
          pricePerNight:   form.pricePerNight,
          cleaningFee:     form.cleaningFee,
          securityDeposit: form.securityDeposit,
          paymentStatus:   form.paymentStatus,
          guestMessage:    form.guestMessage    || undefined,
          ownerNotes:      form.ownerNotes      || undefined,
        }),
      })

      const json = await res.json() as { data: unknown; error: string | null }

      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : t('addModal.errors.createErrorFallback'))
      }

      onCreated()
      onClose()
      return json.data
    }

    sileo.promise(addPromise(), {
      loading: { title: t('addModal.errors.creatingToast') },
      success: { 
        title: t('addModal.errors.createdTitle'), 
        description: t('addModal.errors.createdDesc', { name: form.guestName }) 
      },
      error: (err: unknown) => ({
        title: t('addModal.errors.createErrorTitle'),
        description: err instanceof Error ? err.message : t('addModal.errors.tryAgain')
      })
    })
    .finally(() => setLoading(false))
  }

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      onClick={(e) => { if (e.target === e.currentTarget && !loading) onClose() }}
    >
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-[560px] flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line shrink-0">
          <h2 className="text-lg font-extrabold text-text-main tracking-tight flex items-center gap-2">
            <Plus size={18} className="text-primary" />
            {t('addModal.title')}
          </h2>
          <button
            onClick={onClose}
            aria-label={tCommon('close')}
            disabled={loading}
            className="p-2 rounded-lg text-text-muted hover:text-text-main hover:bg-wash transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        {/* Scrollable body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto flex-1">
          <div className="px-6 py-5 space-y-6">

            {/* ── Unidade ─────────────────────────────────────────────── */}
            <Section title={t('addModal.unit')} icon="home_work">
              <div>
                <Label required>{t('addModal.property')}</Label>
                <select
                  required
                  value={form.propertyId}
                  onChange={(e) => {
                    const propertyId = e.target.value
                    const property = properties.find((p) => p.id === propertyId) ?? null
                    applyFormChange({
                      ...form,
                      propertyId,
                      roomId: '',
                      ...(property
                        ? {
                            pricePerNight:   property.pricePerNight,
                            cleaningFee:     property.cleaningFee,
                            securityDeposit: property.securityDeposit,
                          }
                        : {}),
                    })
                  }}
                  className={selectCls}
                >
                  <option value="">{t('addModal.selectProperty')}</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
              </div>

              {selectedProperty?.hasRooms && selectedProperty.rooms.length > 0 && (
                <div>
                  <Label>{t('addModal.room')}</Label>
                  <select
                    value={form.roomId}
                    onChange={(e) => {
                      const roomId = e.target.value
                      const room = selectedProperty?.rooms.find((r) => r.id === roomId)
                      applyFormChange({
                        ...form,
                        roomId,
                        ...(selectedProperty
                          ? {
                              pricePerNight:   room ? room.pricePerNight : selectedProperty.pricePerNight,
                              cleaningFee:     selectedProperty.cleaningFee,
                              securityDeposit: selectedProperty.securityDeposit,
                            }
                          : {}),
                      })
                    }}
                    className={selectCls}
                  >
                    <option value="">{t('addModal.selectRoom')}</option>
                    {selectedProperty.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} {r.type === 'ENTIRE_PLACE' ? t('addModal.entirePlaceSuffix') : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </Section>

            {/* ── Datas ───────────────────────────────────────────────── */}
            <Section title={t('addModal.dates')} icon="calendar_month">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label required>{t('addModal.checkIn')}</Label>
                  <input
                    type="date"
                    required
                    min={todayISO()}
                    value={form.checkIn}
                    onChange={(e) => {
                      const ci = e.target.value
                      applyFormChange({
                        ...form,
                        checkIn:  ci,
                        checkOut: form.checkOut && form.checkOut <= ci ? '' : form.checkOut,
                      })
                    }}
                    className={inputCls}
                  />
                </div>
                <div>
                  <Label required>{t('addModal.checkOut')}</Label>
                  <input
                    type="date"
                    required
                    min={minCheckOut}
                    value={form.checkOut}
                    onChange={(e) => applyFormChange({ ...form, checkOut: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>

              {nights > 0 && (
                <p className="text-xs font-semibold text-text-muted">
                  <span className="material-symbols-outlined text-sm align-middle mr-1">nights_stay</span>
                  {t('addModal.nights', { count: nights })}
                </p>
              )}

              {/* Availability indicator */}
              {checking && (
                <p className="text-xs text-text-muted flex items-center gap-1">
                  <span className="material-symbols-outlined text-sm animate-spin">progress_activity</span>
                  {t('addModal.checking')}
                </p>
              )}
              {!checking && availability === 'unavailable' && (
                <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2 text-amber-300 text-xs font-semibold">
                  <span className="material-symbols-outlined text-base">warning</span>
                  {t('addModal.unavailable')}
                </div>
              )}
              {!checking && availability === 'available' && nights > 0 && (
                <p className="text-xs text-emerald-400 flex items-center gap-1 font-semibold">
                  <span className="material-symbols-outlined text-sm">check_circle</span>
                  {t('addModal.available')}
                </p>
              )}
            </Section>

            {/* ── Hóspede ─────────────────────────────────────────────── */}
            <Section title={t('addModal.guest')} icon="person">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <Label required>{t('addModal.fullName')}</Label>
                  <input
                    type="text"
                    required
                    value={form.guestName}
                    onChange={(e) => set('guestName', e.target.value)}
                    placeholder={t('addModal.namePlaceholder')}
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label required>{t('addModal.email')}</Label>
                  <input
                    type="email"
                    required
                    value={form.guestEmail}
                    onChange={(e) => set('guestEmail', e.target.value)}
                    placeholder="joao@email.com"
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label>{t('addModal.phone')}</Label>
                  <input
                    type="tel"
                    value={form.guestPhone}
                    onChange={(e) => set('guestPhone', e.target.value)}
                    placeholder="+351 912 345 678"
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label required>{t('addModal.adults')}</Label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={50}
                    value={form.adults}
                    onChange={(e) => set('adults', Math.max(1, Number(e.target.value)))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label>{t('addModal.children')}</Label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={form.children}
                    onChange={(e) => set('children', Math.max(0, Number(e.target.value)))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label>{t('addModal.country')}</Label>
                  <select
                    value={form.guestCountry}
                    onChange={(e) => set('guestCountry', e.target.value)}
                    className={selectCls}
                  >
                    <option value="">{t('addModal.selectCountry')}</option>
                    {COUNTRY_CODES.map((code) => (
                      <option key={code} value={code}>{countryLabel(code, locale)}</option>
                    ))}
                  </select>
                </div>

                <div className="col-span-2">
                  <Label>{t('addModal.messageNotes')}</Label>
                  <textarea
                    rows={3}
                    value={form.guestMessage}
                    onChange={(e) => set('guestMessage', e.target.value)}
                    placeholder={t('addModal.messagePlaceholder')}
                    className={`${inputCls} resize-none`}
                  />
                </div>
              </div>
            </Section>

            {/* ── Pagamento ───────────────────────────────────────────── */}
            <Section title={t('addModal.payment')} icon="payments">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label required>{t('addModal.pricePerNight')}</Label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={0.01}
                    value={form.pricePerNight}
                    onChange={(e) => set('pricePerNight', Number(e.target.value))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label>{t('addModal.cleaningFee')}</Label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={form.cleaningFee}
                    onChange={(e) => set('cleaningFee', Number(e.target.value))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label>{t('addModal.securityDeposit')}</Label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={form.securityDeposit}
                    onChange={(e) => set('securityDeposit', Number(e.target.value))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <Label required>{t('addModal.paymentStatus')}</Label>
                  <select
                    required
                    value={form.paymentStatus}
                    onChange={(e) => set('paymentStatus', e.target.value as 'PAID' | 'UNPAID')}
                    className={selectCls}
                  >
                    <option value="PAID">{t('addModal.paid')}</option>
                    <option value="UNPAID">{t('addModal.unpaid')}</option>
                  </select>
                </div>
              </div>

              {/* Total */}
              {nights > 0 && (
                <div className="bg-wash border border-line rounded-xl px-4 py-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-text-main">{t('addModal.totalCalculated')}</span>
                  <span className="text-base font-extrabold text-text-main">
                    {fmtCurrency(total, locale)}
                  </span>
                </div>
              )}

              <div>
                <Label>{t('addModal.ownerNotes')}</Label>
                <textarea
                  rows={2}
                  value={form.ownerNotes}
                  onChange={(e) => set('ownerNotes', e.target.value)}
                  placeholder={t('addModal.ownerNotesPlaceholder')}
                  className={`${inputCls} resize-none`}
                />
              </div>
            </Section>

            {/* Error */}
          {/* error box removed — replaced by sileo */}
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-line gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-5 py-2 text-sm font-semibold text-text-main border border-line rounded-lg hover:bg-wash transition-colors disabled:opacity-40"
          >
            {tCommon('cancel')}
          </button>
          <button
            type="submit"
            form="add-booking-form"
            disabled={loading || !form.propertyId || !form.checkIn || !form.checkOut || nights <= 0}
            onClick={handleSubmit}
            className="flex items-center gap-2 px-6 py-2 bg-primary text-background text-sm font-bold rounded-lg hover:opacity-90 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <span className="material-symbols-outlined text-base animate-spin">progress_activity</span>
                {t('addModal.creating')}
              </>
            ) : (
              <>
                <Plus size={15} />
                {t('addModal.create')}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const inputCls =
  'w-full border border-line rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary'

const selectCls =
  'w-full border border-line rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary bg-surface'

function Label({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1.5">
      {children}
      {required && <span className="text-red-400 ml-0.5">*</span>}
    </label>
  )
}

function Section({
  title, icon, children,
}: {
  title: string; icon: string; children: React.ReactNode
}) {
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-extrabold uppercase tracking-widest text-text-muted flex items-center gap-1.5 border-b border-line pb-2">
        <span className="material-symbols-outlined text-primary text-base">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  )
}
