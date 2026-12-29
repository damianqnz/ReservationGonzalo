'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { sileo } from 'sileo'
import BedPicker from '@/domains/room/components/BedPicker'
import ServicesChecklist from '@/domains/room/components/ServicesChecklist'
import ToggleSwitch from '@/shared/components/ui/ToggleSwitch'
import { useTranslations } from 'next-intl'

// ─── Slug helper ──────────────────────────────────────────────────────────────

function generateSlug(val: string): string {
  return val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ROOM_TYPES = [
  { value: 'SINGLE', key: 'single' },
  { value: 'DOUBLE', key: 'double' },
  { value: 'TWIN', key: 'twin' },
  { value: 'SUITE', key: 'suite' },
  { value: 'JUNIOR_SUITE', key: 'juniorSuite' },
  { value: 'FAMILY', key: 'family' },
  { value: 'STUDIO', key: 'studio' },
  { value: 'ENTIRE_PLACE', key: 'entirePlace' },
] as const

const ROOM_TYPE_KEY: Record<string, (typeof ROOM_TYPES)[number]['key']> = Object.fromEntries(
  ROOM_TYPES.map((roomType) => [roomType.value, roomType.key]),
)

// ─── Types ────────────────────────────────────────────────────────────────────

interface Step1State {
  title: string
  slug: string
  description: string
  type: string
  address: string
  city: string
  country: string
  zipCode: string
  maxGuests: string
  bedrooms: string
  bathrooms: string
  beds: string
  area: string
  pricePerNight: string
  cleaningFee: string
  securityDeposit: string
  checkInTime: string
  checkOutTime: string
  minNights: string
  maxNights: string
  cancellationPolicy: string
  hasRooms: boolean
  bathroomType: string
  // New fields from COMMIT 1 (Property Details & Redesign)
  arrivalType: string
  floors: string
  hasElevator: boolean
  towelsIncluded: boolean
  petsAllowed: boolean
  childrenAllowed: boolean
  smokingAllowed: boolean
  spaceDescription: string
  accessInfo: string
  interactionInfo: string
  additionalInfo: string
  parkingInfo: string
  extraServices: string
  houseRules: string
  cancellationDays: string
  licenseNumber: string
  hostDescription: string
}

interface RoomDraft {
  localId: string
  id?: string   // set after API POST
  name: string
  type: string
  pricePerNight: number
  maxGuests: number
  bathroomType: string
  bedsList: string[]
  services: string[]
}

const STEP1_INITIAL: Step1State = {
  title: '',
  slug: '',
  description: '',
  type: 'APARTMENT',
  address: '',
  city: '',
  country: 'PT',
  zipCode: '',
  maxGuests: '2',
  bedrooms: '1',
  bathrooms: '1',
  beds: '1',
  area: '',
  pricePerNight: '',
  cleaningFee: '0',
  securityDeposit: '0',
  checkInTime: '15:00',
  checkOutTime: '11:00',
  minNights: '1',
  maxNights: '365',
  cancellationPolicy: 'FLEXIBLE',
  hasRooms: false,
  bathroomType: 'private',
  // New fields from COMMIT 1
  arrivalType: 'autonomous',
  floors: '1',
  hasElevator: false,
  towelsIncluded: false,
  petsAllowed: false,
  childrenAllowed: true,
  smokingAllowed: false,
  spaceDescription: '',
  accessInfo: '',
  interactionInfo: '',
  additionalInfo: '',
  parkingInfo: '',
  extraServices: '',
  houseRules: '',
  cancellationDays: '0',
  licenseNumber: '',
  hostDescription: '',
}

// ─── Shared UI helpers ────────────────────────────────────────────────────────

const INPUT =
  'w-full min-w-0 max-w-full h-10 px-3 rounded-lg border border-line bg-surface text-sm text-text-main focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition'
const SELECT = INPUT + ' cursor-pointer'

function Field({
  label, required, error, hint, children,
}: {
  label: string
  required?: boolean
  error?: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-bold text-text-main uppercase tracking-wider flex items-center gap-1">
          {label}
          {required && <span className="text-red-400">*</span>}
        </label>
        {hint && <span className="text-[10px] text-text-muted font-medium italic">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-[11px] font-medium text-red-400 animate-in fade-in slide-in-from-top-1">{error}</p>}
    </div>
  )
}

function Card({ title, icon, children }: { title: string; icon?: string; children: React.ReactNode }) {
  return (
    <section className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-5 min-w-0">
      <div className="flex items-center gap-2 mb-1">
        {icon && <span className="material-symbols-outlined text-primary text-lg shrink-0">{icon}</span>}
        <h3 className="text-sm font-bold text-text-main uppercase tracking-wider break-words">{title}</h3>
      </div>
      {children}
    </section>
  )
}

// ─── Step indicator ───────────────────────────────────────────────────────────

function StepIndicator({ current }: { current: 1 | 2 | 3 }) {
  const t = useTranslations('Dashboard.newProperty')
  const steps = [
    { n: 1, label: t('stepBasic') },
    { n: 2, label: t('stepRooms') },
    { n: 3, label: t('stepReview') },
  ]

  return (
    <div className="flex items-center gap-0 mb-8">
      {steps.map((s, i) => {
        const done = s.n < current
        const active = s.n === current
        return (
          <div key={s.n} className="flex items-center flex-1 last:flex-none">
            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${done ? 'bg-emerald-500 text-background'
                    : active ? 'bg-primary text-background'
                      : 'bg-wash text-text-muted'
                  }`}
              >
                {done
                  ? <span className="material-symbols-outlined text-base" style={{ fontVariationSettings: "'FILL' 1" }}>check</span>
                  : s.n}
              </div>
              <span className={`text-sm font-semibold hidden sm:block ${active ? 'text-text-main' : 'text-text-muted'}`}>
                {s.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div className={`flex-1 h-px mx-3 ${done ? 'bg-emerald-400' : 'bg-wash-strong'}`} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ─── Step 1 — Basic info form ─────────────────────────────────────────────────

function Step1({
  form,
  setForm,
  slugManual,
  setSlugManual,
  errors,
  spaceConfig,
  setSpaceConfig,
  apiError,
  isSubmitting,
  onContinue,
  onSaveDirect,
}: {
  form: Step1State
  setForm: React.Dispatch<React.SetStateAction<Step1State>>
  slugManual: boolean
  setSlugManual: React.Dispatch<React.SetStateAction<boolean>>
  errors: Partial<Record<keyof Step1State, string>>
  spaceConfig: { bedsList: string[]; services: string[] }
  setSpaceConfig: React.Dispatch<React.SetStateAction<{ bedsList: string[]; services: string[] }>>
  apiError: string | null
  isSubmitting: boolean
  onContinue: () => void   // hasRooms=true: save DRAFT → step 2
  onSaveDirect: () => void   // hasRooms=false: save → redirect
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  function set(field: keyof Step1State, value: string | boolean) {
    setForm((prev) => {
      const next = { ...prev, [field]: value }
      if (field === 'title' && !slugManual) {
        next.slug = generateSlug(value as string)
      }
      return next
    })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (form.hasRooms) onContinue()
    else onSaveDirect()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card title={t('cardBasic')} icon="info">
        <Field label={t('titleLabel')} required error={errors.title}>
          <input className={INPUT} placeholder={t('titlePlaceholder')}
            value={form.title} onChange={(e) => set('title', e.target.value)} />
        </Field>

        <Field label={t('slugLabel')} required error={errors.slug}>
          <input className={INPUT} placeholder={t('slugPlaceholder')}
            value={form.slug} onChange={(e) => { setSlugManual(true); set('slug', e.target.value) }} />
        </Field>

        <Field label={t('descriptionLabel')} required error={errors.description}>
          <textarea
            className="w-full px-3 py-2.5 rounded-lg border border-line bg-surface text-sm text-text-main resize-none focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
            rows={4}
            placeholder={t('descriptionPlaceholder')}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field label={t('typeLabel')}>
            <select className={SELECT} value={form.type} onChange={(e) => set('type', e.target.value)}>
              <option value="APARTMENT">{t('typeApartment')}</option>
              <option value="HOUSE">{t('typeHouse')}</option>
              <option value="VILLA">{t('typeVilla')}</option>
              <option value="STUDIO">{t('typeStudio')}</option>
              <option value="ROOM">{t('typeRoom')}</option>
            </select>
          </Field>
        </div>
      </Card>

      <Card title={t('locationTitle')} icon="location_on">
        <Field label={t('addressLabel')} required error={errors.address}>
          <input className={INPUT} placeholder={t('addressPlaceholder')}
            value={form.address} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field label={t('cityLabel')} required error={errors.city}>
            <input className={INPUT} placeholder={t('cityPlaceholder')}
              value={form.city} onChange={(e) => set('city', e.target.value)} />
          </Field>
          <Field label={t('zipLabel')}>
            <input className={INPUT} placeholder="1200-011"
              value={form.zipCode} onChange={(e) => set('zipCode', e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title={t('detailsTitle')} icon="home">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 [&>*]:min-w-0">
          <Field label={t('maxGuestsLabel')} required error={errors.maxGuests}>
            <input className={INPUT} type="number" min={1} value={form.maxGuests}
              onChange={(e) => set('maxGuests', e.target.value)} />
          </Field>
          <Field label={t('bedroomsLabel')}>
            <input className={INPUT} type="number" min={0} value={form.bedrooms}
              onChange={(e) => set('bedrooms', e.target.value)} />
          </Field>
          <Field label={t('bathroomsLabel')}>
            <input className={INPUT} type="number" min={0} value={form.bathrooms}
              onChange={(e) => set('bathrooms', e.target.value)} />
          </Field>
          <Field label={t('bedsLabel')}>
            <input className={INPUT} type="number" min={1} value={form.beds}
              onChange={(e) => set('beds', e.target.value)} />
          </Field>
        </div>
        <Field label={t('areaLabel')}>
          <input className={INPUT} type="number" min={1} value={form.area}
            onChange={(e) => set('area', e.target.value)} placeholder="0" />
        </Field>
      </Card>

      {/* ── Detalhes do espaço (Modified from HEAD) ── */}
      <Card title={t('spaceDetailsTitle')} icon="architecture">
        <Field label={t('arrivalTypeLabel')}>
          <div className="flex flex-wrap gap-4 mt-2">
            <label className="w-full sm:w-auto sm:flex-1 min-w-0 cursor-pointer group">
              <input type="radio" name="arrivalType" className="sr-only"
                checked={form.arrivalType === 'autonomous'} onChange={() => set('arrivalType', 'autonomous')} />
              <div className={`p-4 rounded-xl border-2 transition-all ${form.arrivalType === 'autonomous' ? 'border-primary bg-primary/5' : 'border-line hover:border-line'}`}>
                <p className="font-bold text-sm text-text-main">{t('arrivalAutonomous')}</p>
                <p className="text-xs text-text-muted mt-1">{t('arrivalAutonomousDesc')}</p>
              </div>
            </label>
            <label className="w-full sm:w-auto sm:flex-1 min-w-0 cursor-pointer group">
              <input type="radio" name="arrivalType" className="sr-only"
                checked={form.arrivalType === 'guided'} onChange={() => set('arrivalType', 'guided')} />
              <div className={`p-4 rounded-xl border-2 transition-all ${form.arrivalType === 'guided' ? 'border-primary bg-primary/5' : 'border-line hover:border-line'}`}>
                <p className="font-bold text-sm text-text-main">{t('arrivalGuided')}</p>
                <p className="text-xs text-text-muted mt-1">{t('arrivalGuidedDesc')}</p>
              </div>
            </label>
          </div>
        </Field>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 [&>*]:min-w-0">
          <Field label={t('floorsLabel')}>
            <input className={INPUT} type="number" min="1" max="20" value={form.floors}
              onChange={(e) => set('floors', e.target.value)} />
            <p className="text-[11px] text-text-muted mt-1">{t('floorsHint')}</p>
          </Field>
          <div className="flex items-center min-w-0">
            {Number(form.floors) > 1 && (
              <ToggleSwitch checked={form.hasElevator} onChange={(v) => set('hasElevator', v)} label={t('elevatorLabel')} />
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-y-6 gap-x-12 pt-2 [&>*]:min-w-0">
          <ToggleSwitch checked={form.towelsIncluded} onChange={(v) => set('towelsIncluded', v)} label={t('towelsLabel')} helper={t('towelsHelper')} />
          <ToggleSwitch checked={form.petsAllowed} onChange={(v) => set('petsAllowed', v)} label={t('petsLabel')} />
          <ToggleSwitch checked={form.childrenAllowed} onChange={(v) => set('childrenAllowed', v)} label={t('childrenLabel')} helper={t('childrenHelper')} />
          <ToggleSwitch checked={form.smokingAllowed} onChange={(v) => set('smokingAllowed', v)} label={t('smokingLabel')} />
        </div>
      </Card>

      {/* ── Informação para hóspedes (Modified from HEAD) ── */}
      <Card title={t('guestInfoTitle')} icon="chat">
        <div className="space-y-5">
          <Field label={t('spaceDescriptionLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-32 resize-none"
              placeholder={t('spaceDescriptionPlaceholder')}
              value={form.spaceDescription} onChange={(e) => set('spaceDescription', e.target.value)} />
          </Field>
          <Field label={t('accessInfoLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-24 resize-none"
              placeholder={t('accessInfoPlaceholder')}
              value={form.accessInfo} onChange={(e) => set('accessInfo', e.target.value)} />
          </Field>
          <Field label={t('interactionLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-24 resize-none"
              placeholder={t('interactionPlaceholder')}
              value={form.interactionInfo} onChange={(e) => set('interactionInfo', e.target.value)} />
          </Field>
          <Field label={t('additionalLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-24 resize-none"
              placeholder={t('additionalPlaceholder')}
              value={form.additionalInfo} onChange={(e) => set('additionalInfo', e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title={t('rulesTitle')} icon="rule">
        <div className="space-y-5">
          <Field label={t('parkingLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-20 resize-none"
              placeholder={t('parkingPlaceholder')}
              value={form.parkingInfo} onChange={(e) => set('parkingInfo', e.target.value)} />
          </Field>
          <Field label={t('extraServicesLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-20 resize-none"
              placeholder={t('extraServicesPlaceholder')}
              value={form.extraServices} onChange={(e) => set('extraServices', e.target.value)} />
          </Field>
          <Field label={t('houseRulesLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-24 resize-none"
              placeholder={t('houseRulesPlaceholder')}
              value={form.houseRules} onChange={(e) => set('houseRules', e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title={t('hostTitle')} icon="person">
        <div className="space-y-5">
          <Field label={t('licenseLabel')}>
            <input className={INPUT} placeholder="XXXXX/AL" value={form.licenseNumber} onChange={(e) => set('licenseNumber', e.target.value)} />
          </Field>
          <Field label={t('hostBioLabel')}>
            <textarea className="w-full px-3 py-2.5 rounded-lg border border-line text-sm h-32 resize-none"
              placeholder={t('hostBioPlaceholder')}
              value={form.hostDescription} onChange={(e) => set('hostDescription', e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card title={t('pricingTitle')} icon="payments">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 [&>*]:min-w-0">
          <Field label={t('priceLabel')} required error={errors.pricePerNight}>
            <input className={INPUT} type="number" min={0} step="0.01" value={form.pricePerNight}
              onChange={(e) => set('pricePerNight', e.target.value)} />
          </Field>
          <Field label={t('cleaningLabel')}>
            <input className={INPUT} type="number" min={0} value={form.cleaningFee}
              onChange={(e) => set('cleaningFee', e.target.value)} />
          </Field>
          <Field label={t('depositLabel')}>
            <input className={INPUT} type="number" min={0} value={form.securityDeposit}
              onChange={(e) => set('securityDeposit', e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field label={t('checkIn')}>
            <input className={INPUT} type="time" value={form.checkInTime}
              onChange={(e) => set('checkInTime', e.target.value)} />
          </Field>
          <Field label={t('checkOut')}>
            <input className={INPUT} type="time" value={form.checkOutTime}
              onChange={(e) => set('checkOutTime', e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
          <Field label={t('minNightsLabel')}>
            <input className={INPUT} type="number" min={1} value={form.minNights}
              onChange={(e) => set('minNights', e.target.value)} />
          </Field>
          <Field label={t('maxNightsLabel')}>
            <input className={INPUT} type="number" min={1} value={form.maxNights}
              onChange={(e) => set('maxNights', e.target.value)} />
          </Field>
        </div>
        <Field label={t('policyLabel')}>
          <select className={SELECT} value={form.cancellationPolicy}
            onChange={(e) => set('cancellationPolicy', e.target.value)}>
            <option value="FLEXIBLE">{t('policyFlexible')}</option>
            <option value="MODERATE">{t('policyModerate')}</option>
            <option value="STRICT">{t('policyStrict')}</option>
          </select>
        </Field>

        <div className="pt-2">
          <Field label={t('cancellationDaysLabel')}>
            <input className={INPUT} type="number" min="0" value={form.cancellationDays}
              onChange={(e) => set('cancellationDays', e.target.value)} />
          </Field>
        </div>

        {/* hasRooms toggle */}
        <label className="flex items-center gap-3 cursor-pointer select-none pt-4">
          <input
            type="checkbox"
            className="w-4 h-4 rounded border-line text-primary focus:ring-primary/30"
            checked={form.hasRooms}
            onChange={(e) => set('hasRooms', e.target.checked)}
          />
          <span className="text-sm font-semibold text-text-main">
            {t('hasRoomsLabel')}
          </span>
        </label>
      </Card>

      {/* ── hasRooms=true notice ── */}
      {form.hasRooms && (
        <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl px-5 py-4 text-sm text-blue-300">
          <p className="font-semibold mb-1">{t('hasRoomsNoticeTitle')}</p>
          <p className="text-blue-400">
            {t('hasRoomsNoticeDesc')}
          </p>
        </div>
      )}

      {/* ── Configuração do espaço (only when hasRooms=false) ── */}
      {!form.hasRooms && (
        <>
          <Card title={t('bathroomTitle')} icon="bathtub">
            <Field label={t('bathroomTypeLabel')}>
              <select className={SELECT} value={form.bathroomType}
                onChange={(e) => set('bathroomType', e.target.value)}>
                <option value="private">{tCommon('bathroomType.private')}</option>
                <option value="shared">{tCommon('bathroomType.shared')}</option>
              </select>
            </Field>
          </Card>

          <Card title={t('bedsCardTitle')} icon="bed">
            <div className="min-w-0 [&_select]:min-w-0">
              <BedPicker
                value={spaceConfig.bedsList}
                onChange={(v) => setSpaceConfig((p) => ({ ...p, bedsList: v }))}
              />
            </div>
          </Card>

          <Card title={t('servicesCardTitle')} icon="check_circle">
            <div className="min-w-0 [&_select]:min-w-0">
              <ServicesChecklist
                value={spaceConfig.services}
                onChange={(v) => setSpaceConfig((p) => ({ ...p, services: v }))}
              />
            </div>
          </Card>
        </>
      )}

      {/* ── Error ── */}
      {apiError && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3 text-sm text-red-400">
          {apiError}
        </div>
      )}

      {/* ── Actions ── */}
      <div className="flex flex-wrap items-center gap-3 pb-8">
        <Link href="/dashboard/properties"
          className="px-6 py-2.5 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors">
          {tCommon('cancel')}
        </Link>
        <button
          type="submit"
          disabled={isSubmitting}
          className="ml-auto px-4 sm:px-8 py-2.5 bg-primary hover:bg-primary/90 text-background rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {isSubmitting ? (
            <><span className="w-4 h-4 border-2 border-line-strong border-t-white rounded-full animate-spin" /> {t('saving')}</>
          ) : form.hasRooms ? (
            <>{t('continue')} <span className="material-symbols-outlined text-base">arrow_forward</span></>
          ) : (
            <><span className="material-symbols-outlined text-lg">add</span> {t('createProperty')}</>
          )}
        </button>
      </div>
    </form>
  )
}

// ─── InlineRoomForm ───────────────────────────────────────────────────────────

function InlineRoomForm({
  propertyId,
  roomsCount,
  onSaved,
  onCancel,
}: {
  propertyId: string
  roomsCount: number
  onSaved: (room: RoomDraft) => void
  onCancel: () => void
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  const [name, setName] = useState('')
  const [type, setType] = useState('DOUBLE')
  const [price, setPrice] = useState('')
  const [maxGuests, setMaxGuests] = useState('2')
  const [bedrooms, setBedrooms] = useState('1')
  const [bathrooms, setBathrooms] = useState('1')
  const [bathroomType, setBathroomType] = useState('private')
  const [bedsList, setBedsList] = useState<string[]>([])
  const [services, setServices] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function reset() {
    setName(''); setType('DOUBLE'); setPrice(''); setMaxGuests('2')
    setBedrooms('1'); setBathrooms('1'); setBathroomType('private')
    setBedsList([]); setServices([])
  }

  async function handleSave() {
    if (!name.trim()) {
      setError(t('nameRequired'))
      return
    }
    if (!price || Number(price) <= 0) {
      setError(t('priceRequired'))
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/properties/${propertyId}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          type,
          pricePerNight: Number(price),
          maxGuests: Number(maxGuests),
          bedrooms: Number(bedrooms),
          bathrooms: Number(bathrooms),
          beds: Math.max(1, bedsList.length),
          bathroomType,
          bedsList: bedsList.length > 0 ? JSON.stringify(bedsList) : undefined,
          services: services.length > 0 ? JSON.stringify(services) : undefined,
          order: roomsCount,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || t('saveRoomError'))
        return
      }
      onSaved({
        localId: crypto.randomUUID(),
        id: json.data.id,
        name: name.trim(),
        type,
        pricePerNight: Number(price),
        maxGuests: Number(maxGuests),
        bathroomType,
        bedsList,
        services,
      })
      reset()
      sileo.success({
        title: t('roomAddedTitle'),
        description: t('roomAddedDesc', { name: name.trim() }),
      })
    } catch {
      setError(t('connectionError'))
    } finally {
      setSaving(false)
    }
  }

  const roomTypeKey = ROOM_TYPE_KEY[type]
  const roomTypeLabel = roomTypeKey ? tCommon(`roomType.${roomTypeKey}`) : type

  return (
    <div className="border-2 border-primary/20 rounded-2xl bg-surface p-4 sm:p-5 space-y-4 min-w-0">
      <h4 className="text-sm font-bold text-text-main flex items-center gap-2">
        <span className="material-symbols-outlined text-primary text-base">add_box</span>
        {t('newRoomTitle')}
      </h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
        <Field label={t('roomNameLabel')} required>
          <input className={INPUT} placeholder={t('roomNamePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('roomTypeLabel')}>
          <select className={SELECT} value={type} onChange={(e) => setType(e.target.value)}>
            {ROOM_TYPES.map((roomType) => <option key={roomType.value} value={roomType.value}>{tCommon(`roomType.${roomType.key}`)}</option>)}
          </select>
        </Field>
        <Field label={t('priceLabelRoom')} required>
          <input className={INPUT} type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label={t('maxGuestsLabel')}>
          <input className={INPUT} type="number" min={1} value={maxGuests} onChange={(e) => setMaxGuests(e.target.value)} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
        <Field label={t('bedroomsLabel')}>
          <input
            className={INPUT}
            type="number"
            min={0}
            max={20}
            value={bedrooms}
            onChange={(e) => setBedrooms(e.target.value)}
          />
        </Field>
        <Field label={t('bathroomsLabel')}>
          <input
            className={INPUT}
            type="number"
            min={1}
            max={20}
            value={bathrooms}
            onChange={(e) => setBathrooms(e.target.value)}
          />
        </Field>
      </div>

      <Field label={t('bathroomTitle')}>
        <select className={SELECT} value={bathroomType} onChange={(e) => setBathroomType(e.target.value)}>
          <option value="private">{tCommon('bathroomType.private')}</option>
          <option value="shared">{tCommon('bathroomType.shared')}</option>
        </select>
      </Field>

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-2">{t('bedsTitle')}</p>
        <div className="min-w-0 [&_select]:min-w-0">
          <BedPicker value={bedsList} onChange={setBedsList} />
        </div>
      </div>

      <details className="group">
        <summary className="text-sm font-semibold text-text-main cursor-pointer list-none flex items-center gap-2">
          <span className="material-symbols-outlined text-base text-text-muted group-open:rotate-90 transition-transform">
            chevron_right
          </span>
          {t('servicesTitle')}
        </summary>
        <div className="mt-3">
          <div className="min-w-0 [&_select]:min-w-0">
            <ServicesChecklist value={services} onChange={setServices} />
          </div>
        </div>
      </details>

      {error && (
        <p className="text-xs text-red-400">{error}</p>
      )}

      <div className="flex flex-wrap gap-3 pt-1">
        <button type="button" onClick={onCancel} className="px-5 py-2 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors">{tCommon('cancel')}</button>
        <button type="button" onClick={handleSave} disabled={saving} className="ml-auto px-6 py-2 bg-primary text-background rounded-xl text-sm font-semibold hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 flex items-center gap-2">
          {saving ? <><span className="w-4 h-4 border-2 border-line-strong border-t-white rounded-full animate-spin" /> {t('saving')}</> : <><span className="material-symbols-outlined text-base">add</span> {t('addRoom', { type: roomTypeLabel })}</>}
        </button>
      </div>
    </div>
  )
}

// ─── Step 2 — Rooms ───────────────────────────────────────────────────────────

function Step2({
  propertyId, rooms, setRooms, onBack, onContinue,
}: {
  propertyId: string
  rooms: RoomDraft[]
  setRooms: React.Dispatch<React.SetStateAction<RoomDraft[]>>
  onBack: () => void
  onContinue: () => void
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  const [showForm, setShowForm] = useState(false)

  function removeRoom(localId: string) {
    setRooms((prev) => prev.filter((r) => r.localId !== localId))
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-xl font-extrabold text-text-main tracking-tight">{t('roomsTitle')}</h3>
        <p className="text-sm text-text-muted mt-1">{t('roomsSubtitle')}</p>
      </div>

      <section className="space-y-4">
        {rooms.length > 0 && (
          <div className="space-y-3">
            {rooms.map((room) => (
              <div key={room.localId} className="bg-surface rounded-xl border border-line shadow-sm px-4 sm:px-5 py-4 flex items-center justify-between gap-4 min-w-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-text-main text-sm truncate">{room.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 bg-wash text-text-main rounded-full">{ROOM_TYPE_KEY[room.type] ? tCommon(`roomType.${ROOM_TYPE_KEY[room.type]}`) : room.type}</span>
                  </div>
                  <p className="text-xs text-text-muted mt-0.5">{t('pricePerNight', { price: String(room.pricePerNight) })} · {t('guestsCount', { count: room.maxGuests })}</p>
                </div>
                <button onClick={() => removeRoom(room.localId)} className="text-text-muted hover:text-red-400 transition-colors p-1.5 rounded-lg hover:bg-red-500/10"><span className="material-symbols-outlined text-base">delete</span></button>
              </div>
            ))}
          </div>
        )}

        {rooms.length === 0 && !showForm && (
          <p className="text-sm text-text-muted italic">{t('noRooms')}</p>
        )}

        {showForm && (
          <InlineRoomForm
            propertyId={propertyId}
            roomsCount={rooms.length}
            onSaved={(room) => {
              setRooms((prev) => [...prev, room])
              setShowForm(false)
            }}
            onCancel={() => setShowForm(false)}
          />
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3 pb-8 pt-4 border-t border-line">
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 px-6 py-2.5 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors">
          <span className="material-symbols-outlined text-base">arrow_back</span> {tCommon('back')}
        </button>
        <button type="button" onClick={onContinue} disabled={rooms.length === 0} className="ml-auto px-4 sm:px-8 py-2.5 bg-primary hover:bg-primary/90 text-background rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-40">
          {t('continue')} <span className="material-symbols-outlined text-base">arrow_forward</span>
        </button>
      </div>
    </div>
  )
}

// ─── Step 3 — Review ──────────────────────────────────────────────────────────

function Step3({
  form, rooms, propertyId, onBack,
}: {
  form: Step1State
  rooms: RoomDraft[]
  propertyId: string
  onBack: () => void
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)

  async function handleFinalize() {
    setSaving(true); setApiError(null)
    try {
      const res = await fetch(`/api/properties/${propertyId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'ACTIVE' }),
      })
      if (!res.ok) {
        const json = await res.json()
        setApiError(json.error || t('publishError'))
        return
      }
      router.push(`/dashboard/properties/${propertyId}/images?created=1`)
    } catch {
      setApiError(t('connectionError'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-4 min-w-0">
        <h3 className="text-sm font-bold text-text-main uppercase tracking-wider">{t('propertyTitle')}</h3>
        <p className="font-bold text-lg break-words">{form.title}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-text-main">
          <p>{t('locationLine', { value: `${form.city}, ${form.country}` })}</p>
          <p>{t('basePriceLine', { value: t('pricePerNight', { price: String(form.pricePerNight) }) })}</p>
          <p>{t('occupancyLine', { value: t('upToGuests', { count: form.maxGuests }) })}</p>
          <p>{t('typeLine', { value: form.type })}</p>
        </div>
      </div>

      {rooms.length > 0 && (
        <div className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-3 min-w-0">
          <h3 className="text-sm font-bold text-text-main uppercase tracking-wider">{t('roomsReviewTitle', { count: rooms.length })}</h3>
          <div className="divide-y divide-line">
            {rooms.map((r) => (
              <div key={r.localId} className="py-2 flex justify-between gap-3 text-sm">
                <span className="min-w-0 break-words">{r.name} ({ROOM_TYPE_KEY[r.type] ? tCommon(`roomType.${ROOM_TYPE_KEY[r.type]}`) : r.type})</span>
                <span className="font-bold shrink-0">{t('pricePerNight', { price: String(r.pricePerNight) })}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {apiError && <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3 text-sm text-red-400">{apiError}</div>}

      <div className="flex flex-wrap items-center gap-3 pb-8 pt-4 border-t border-line">
        <button type="button" onClick={onBack} className="px-4 sm:px-6 py-2.5 rounded-xl border border-line text-sm font-semibold text-text-main hover:bg-wash transition-colors">{tCommon('back')}</button>
        <button type="button" onClick={handleFinalize} disabled={saving} className="ml-auto px-4 sm:px-8 py-2.5 bg-primary hover:opacity-90 text-background rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 disabled:opacity-60">
          {saving ? t('publishing') : <><span className="material-symbols-outlined text-base">check</span> {t('publish')}</>}
        </button>
      </div>
    </div>
  )
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function NewPropertyPage() {
  const t = useTranslations('Dashboard.newProperty')
  const router = useRouter()
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [form, setForm] = useState<Step1State>(STEP1_INITIAL)
  const [slugManual, setSlugManual] = useState(false)
  const [propertyId, setPropertyId] = useState<string | null>(null)
  const [rooms, setRooms] = useState<RoomDraft[]>([])
  const [errors, setErrors] = useState<Partial<Record<keyof Step1State, string>>>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [spaceConfig, setSpaceConfig] = useState<{ bedsList: string[]; services: string[] }>({ bedsList: [], services: [] })

  function validateStep1(): boolean {
    const e: Partial<Record<keyof Step1State, string>> = {}
    if (!form.title.trim()) e.title = t('errors.titleRequired')
    if (!form.slug.trim()) e.slug = t('errors.slugRequired')
    if (!form.description.trim()) e.description = t('errors.descriptionRequired')
    if (!form.address.trim()) e.address = t('errors.addressRequired')
    if (!form.city.trim()) e.city = t('errors.cityRequired')
    if (!form.pricePerNight || Number(form.pricePerNight) <= 0) e.pricePerNight = t('errors.priceInvalid')
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function buildPayload(status: 'DRAFT' | 'ACTIVE') {
    return {
      title: form.title.trim(),
      slug: form.slug.trim(),
      description: form.description.trim(),
      type: form.type,
      status,
      address: form.address.trim(),
      city: form.city.trim(),
      country: form.country || 'PT',
      zipCode: form.zipCode.trim() || undefined,
      maxGuests: Number(form.maxGuests),
      bedrooms: Number(form.bedrooms),
      bathrooms: Number(form.bathrooms),
      beds: Number(form.beds),
      area: form.area ? Number(form.area) : undefined,
      pricePerNight: Number(form.pricePerNight),
      cleaningFee: Number(form.cleaningFee) || 0,
      securityDeposit: Number(form.securityDeposit) || 0,
      checkInTime: form.checkInTime || '15:00',
      checkOutTime: form.checkOutTime || '11:00',
      minNights: Number(form.minNights) || 1,
      maxNights: Number(form.maxNights) || 365,
      cancellationPolicy: form.cancellationPolicy,
      hasRooms: form.hasRooms,
      bathroomType: !form.hasRooms ? form.bathroomType : undefined,
      bedsConfig: !form.hasRooms && spaceConfig.bedsList.length > 0 ? JSON.stringify(spaceConfig.bedsList) : undefined,
      services: !form.hasRooms && spaceConfig.services.length > 0 ? JSON.stringify(spaceConfig.services) : undefined,
      // New fields from COMMIT 1
      arrivalType: form.arrivalType,
      floors: Number(form.floors) || 1,
      hasElevator: form.hasElevator,
      towelsIncluded: form.towelsIncluded,
      petsAllowed: form.petsAllowed,
      childrenAllowed: form.childrenAllowed,
      smokingAllowed: form.smokingAllowed,
      spaceDescription: form.spaceDescription.trim() || undefined,
      accessInfo: form.accessInfo.trim() || undefined,
      interactionInfo: form.interactionInfo.trim() || undefined,
      additionalInfo: form.additionalInfo.trim() || undefined,
      parkingInfo: form.parkingInfo.trim() || undefined,
      extraServices: form.extraServices.trim() || undefined,
      houseRules: form.houseRules.trim() || undefined,
      cancellationDays: Number(form.cancellationDays) || 0,
      licenseNumber: form.licenseNumber.trim() || undefined,
      hostDescription: form.hostDescription.trim() || undefined,
    }
  }

  async function handleSaveDirect() {
    if (!validateStep1()) return
    setIsSubmitting(true); setApiError(null)
    try {
      const res = await fetch('/api/properties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload('ACTIVE')),
      })
      const data = await res.json()
      if (!res.ok) { setApiError(data.error || t('errors.createError')); return }
      router.push(`/dashboard/properties/${data.data.id}/images?created=1`)
    } catch {
      setApiError(t('connectionError'))
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleContinue() {
    if (!validateStep1()) return
    setIsSubmitting(true); setApiError(null)
    try {
      const res = await fetch('/api/properties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload('DRAFT')),
      })
      const data = await res.json()
      if (!res.ok) { setApiError(data.error || t('errors.saveError')); return }
      setPropertyId(data.data.id); setStep(2)
    } catch {
      setApiError(t('connectionError'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const showIndicator = form.hasRooms || step > 1

  return (
    <div className="max-w-3xl pb-20 min-w-0">
      <div className="flex items-center gap-4 mb-8">
        <button onClick={() => step > 1 ? setStep((s) => (s - 1) as 1 | 2) : router.back()}
          className="p-2 shrink-0 rounded-xl hover:bg-wash text-text-muted transition-colors"><span className="material-symbols-outlined text-lg">arrow_back</span></button>
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold text-text-main tracking-tight break-words">{t('mainTitle')}</h2>
          <p className="text-sm text-text-muted break-words">{step === 1 ? t('step1Subtitle') : step === 2 ? t('step2Subtitle') : t('step3Subtitle')}</p>
        </div>
      </div>

      {showIndicator && <StepIndicator current={step} />}

      {step === 1 && (
        <Step1 form={form} setForm={setForm} slugManual={slugManual} setSlugManual={setSlugManual}
          errors={errors} spaceConfig={spaceConfig} setSpaceConfig={setSpaceConfig}
          apiError={apiError} isSubmitting={isSubmitting} onContinue={handleContinue} onSaveDirect={handleSaveDirect} />
      )}
      {step === 2 && propertyId && (
        <Step2 propertyId={propertyId} rooms={rooms} setRooms={setRooms} onBack={() => setStep(1)} onContinue={() => setStep(3)} />
      )}
      {step === 3 && propertyId && (
        <Step3 form={form} rooms={rooms} propertyId={propertyId} onBack={() => setStep(2)} />
      )}
    </div>
  )
}
