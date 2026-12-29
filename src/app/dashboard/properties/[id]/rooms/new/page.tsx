'use client'

import { useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import BedPicker from '@/domains/room/components/BedPicker'
import ServicesChecklist from '@/domains/room/components/ServicesChecklist'
import { useTranslations } from 'next-intl'

// ─── Constants ────────────────────────────────────────────────────────────────

const ROOM_TYPES = [
  { value: 'SINGLE',       key: 'single'      },
  { value: 'DOUBLE',       key: 'double'      },
  { value: 'TWIN',         key: 'twin'        },
  { value: 'SUITE',        key: 'suite'       },
  { value: 'JUNIOR_SUITE', key: 'juniorSuite' },
  { value: 'FAMILY',       key: 'family'      },
  { value: 'STUDIO',       key: 'studio'      },
  { value: 'ENTIRE_PLACE', key: 'entirePlace' },
] as const

const ROOM_STATUSES = [
  { value: 'ACTIVE',      key: 'active'      },
  { value: 'INACTIVE',    key: 'inactive'    },
  { value: 'MAINTENANCE', key: 'maintenance' },
] as const

const BATHROOM_TYPES = [
  { value: 'private', key: 'private' },
  { value: 'shared',  key: 'shared'  },
] as const

// ─── Form state ───────────────────────────────────────────────────────────────

interface FormState {
  name:          string
  description:   string
  type:          string
  status:        string
  maxGuests:     number
  bedrooms:      number
  bathrooms:     number
  bathroomType:  string
  pricePerNight: number
  order:         number
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function NewRoomPage() {
  const t = useTranslations('Dashboard.rooms')
  const tCommon = useTranslations('Dashboard.common')
  const router     = useRouter()
  const params     = useParams<{ id: string }>()
  const propertyId = params.id

  const [form, setForm] = useState<FormState>({
    name:          '',
    description:   '',
    type:          'DOUBLE',
    status:        'ACTIVE',
    maxGuests:     2,
    bedrooms:      1,
    bathrooms:     1,
    bathroomType:  'private',
    pricePerNight: 0,
    order:         0,
  })
  const [bedsList,  setBedsList]  = useState<string[]>([])
  const [services,  setServices]  = useState<string[]>([])
  const [loading,   setLoading]   = useState(false)
  const [error,     setError]     = useState<string | null>(null)

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)

    try {
      const res = await fetch(`/api/properties/${propertyId}/rooms`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          pricePerNight: Number(form.pricePerNight),
          maxGuests:     Number(form.maxGuests),
          bedrooms:      Number(form.bedrooms),
          bathrooms:     Number(form.bathrooms),
          order:         Number(form.order),
          // beds derived from bedsList; fallback to 1
          beds:          Math.max(1, bedsList.length),
          bedsList:      bedsList.length > 0 ? JSON.stringify(bedsList) : undefined,
          services:      services.length  > 0 ? JSON.stringify(services) : undefined,
        }),
      })

      const json = await res.json()

      if (!res.ok) {
        setError(typeof json.error === 'string' ? json.error : JSON.stringify(json.error))
        return
      }

      router.push(`/dashboard/properties/${propertyId}/rooms/${json.data.id}/images`)
    } catch {
      setError(t('connectionError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-8 max-w-2xl min-w-0">
      {/* Header */}
      <div className="flex items-center gap-4 min-w-0">
        <Link
          href={`/dashboard/properties/${propertyId}/rooms`}
          className="p-2 shrink-0 rounded-lg hover:bg-wash transition-colors text-text-muted hover:text-text-main"
          title={tCommon('back')}
          aria-label={tCommon('back')}
        >
          <span className="material-symbols-outlined text-lg">arrow_back</span>
        </Link>
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold text-text-main tracking-tight break-words">{t('newTitle')}</h2>
          <p className="text-text-muted text-sm mt-0.5 break-words">{t('newSubtitle')}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">

        {/* ── Informações gerais ──────────────────────────────────────── */}
        <Section title={t('generalTitle')} icon="info">

          {/* Name */}
          <div>
            <Label required>{t('nameLabel')}</Label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder={t('namePlaceholder')}
              className={inputCls}
            />
          </div>

          {/* Description */}
          <div>
            <Label>{t('descriptionLabel')}</Label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
              placeholder={t('descriptionPlaceholder')}
              className={`${inputCls} resize-none`}
            />
          </div>

          {/* Type + Status */}
          <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <Label required>{t('typeLabel')}</Label>
              <select
                required
                value={form.type}
                onChange={(e) => set('type', e.target.value)}
                className={`${inputCls} bg-surface`}
              >
                {ROOM_TYPES.map((roomType) => (
                  <option key={roomType.value} value={roomType.value}>{tCommon(`roomType.${roomType.key}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>{t('statusLabel')}</Label>
              <select
                value={form.status}
                onChange={(e) => set('status', e.target.value)}
                className={`${inputCls} bg-surface`}
              >
                {ROOM_STATUSES.map((status) => (
                  <option key={status.value} value={status.value}>{tCommon(`roomStatus.${status.key}`)}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Guests + Price */}
          <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <Label required>{t('maxGuestsLabel')}</Label>
              <input
                type="number"
                required
                min={1}
                max={20}
                value={form.maxGuests}
                onChange={(e) => set('maxGuests', Number(e.target.value))}
                className={inputCls}
              />
            </div>
            <div>
              <Label required>{t('priceLabel')}</Label>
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
          </div>

          {/* Bedrooms + Order */}
          <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <Label>{t('bedroomsLabel')}</Label>
              <input
                type="number"
                min={0}
                max={20}
                value={form.bedrooms}
                onChange={(e) => set('bedrooms', Number(e.target.value))}
                className={inputCls}
              />
            </div>
            <div>
              <Label>{t('orderLabel')}</Label>
              <input
                type="number"
                min={0}
                value={form.order}
                onChange={(e) => set('order', Number(e.target.value))}
                className={inputCls}
              />
            </div>
          </div>
        </Section>

        {/* ── WC ──────────────────────────────────────────────────────── */}
        <Section title={t('bathroomTitle')} icon="bathtub">
          <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <Label required>{t('bathroomTypeLabel')}</Label>
              <select
                required
                value={form.bathroomType}
                onChange={(e) => set('bathroomType', e.target.value)}
                className={`${inputCls} bg-surface`}
              >
                {BATHROOM_TYPES.map((bathroomType) => (
                  <option key={bathroomType.value} value={bathroomType.value}>{tCommon(`bathroomType.${bathroomType.key}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>{t('bathroomsLabel')}</Label>
              <input
                type="number"
                min={0}
                max={20}
                value={form.bathrooms}
                onChange={(e) => set('bathrooms', Number(e.target.value))}
                className={inputCls}
              />
            </div>
          </div>
        </Section>

        {/* ── Camas ───────────────────────────────────────────────────── */}
        <Section title={t('bedsTitle')} icon="bed">
          <div className="min-w-0 [&_select]:min-w-0">
            <BedPicker value={bedsList} onChange={setBedsList} />
          </div>
        </Section>

        {/* ── Serviços incluídos ──────────────────────────────────────── */}
        <Section title={t('servicesTitle')} icon="check_circle">
          <div className="min-w-0">
            <ServicesChecklist value={services} onChange={setServices} />
          </div>
        </Section>

        {/* Error */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm">
            {error}
          </div>
        )}

        {/* Submit */}
        <div className="flex flex-wrap gap-3 pb-8">
          <button
            type="submit"
            disabled={loading}
            className="bg-primary text-background px-8 py-2.5 rounded-xl font-semibold hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
          >
            {loading ? t('creating') : t('create')}
          </button>
          <Link
            href={`/dashboard/properties/${propertyId}/rooms`}
            className="px-6 py-2.5 rounded-xl font-semibold text-text-main border border-line hover:bg-wash transition-colors text-sm"
          >
            {tCommon('cancel')}
          </Link>
        </div>
      </form>
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const inputCls =
  'w-full min-w-0 max-w-full border border-line rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary'

function Label({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block text-sm font-semibold text-text-main mb-1.5 break-words">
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
    <div className="bg-surface rounded-2xl border border-line shadow-sm p-4 sm:p-6 space-y-5 min-w-0">
      <h3 className="font-bold text-text-main flex items-center gap-2 text-sm uppercase tracking-wider break-words">
        <span className="material-symbols-outlined text-primary text-lg shrink-0">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  )
}
