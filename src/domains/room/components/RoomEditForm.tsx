'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { sileo } from 'sileo'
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

// ─── Types ────────────────────────────────────────────────────────────────────

interface RoomData {
  id:           string
  name:         string
  description:  string | null
  type:         string
  status:       string
  maxGuests:    number
  bedrooms:     number
  bathrooms:    number
  bathroomType: string | null
  beds:         number
  bedsList:     string | null
  services:     string | null
  pricePerNight: number
  order:        number
}

interface Props {
  propertyId: string
  room:       RoomData
}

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

// ─── Component ────────────────────────────────────────────────────────────────

export default function RoomEditForm({ propertyId, room }: Props) {
  const t = useTranslations('Dashboard.rooms')
  const tRoom = useTranslations('Dashboard.room')
  const tCommon = useTranslations('Dashboard.common')
  const router = useRouter()

  const [form, setForm] = useState<FormState>({
    name:          room.name,
    description:   room.description   ?? '',
    type:          room.type,
    status:        room.status,
    maxGuests:     room.maxGuests,
    bedrooms:      room.bedrooms,
    bathrooms:     room.bathrooms,
    bathroomType:  room.bathroomType  ?? 'private',
    pricePerNight: room.pricePerNight,
    order:         room.order,
  })

  const [bedsList, setBedsList] = useState<string[]>(() => {
    try { return room.bedsList ? (JSON.parse(room.bedsList) as string[]) : [] } catch { return [] }
  })
  const [services, setServices] = useState<string[]>(() => {
    try { return room.services ? (JSON.parse(room.services) as string[]) : [] } catch { return [] }
  })

  const [loading, setLoading] = useState(false)

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)

    const submitPromise = async () => {
      const res = await fetch(`/api/rooms/${room.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          pricePerNight: Number(form.pricePerNight),
          maxGuests:     Number(form.maxGuests),
          bedrooms:      Number(form.bedrooms),
          bathrooms:     Number(form.bathrooms),
          order:         Number(form.order),
          beds:          Math.max(1, bedsList.length),
          bedsList:      bedsList.length > 0 ? JSON.stringify(bedsList) : null,
          services:      services.length  > 0 ? JSON.stringify(services) : null,
        }),
      })

      const json = await res.json()

      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : tRoom('editForm.saveErrorFallback'))
      }

      router.refresh()
      return json
    }

    sileo.promise(submitPromise(), {
      loading: { title: tRoom('editForm.savingToast') },
      success: { 
        title: tRoom('editForm.savedTitle'), 
        description: tRoom('editForm.savedDesc') 
      },
      error: (err) => ({ 
        title: tRoom('editForm.saveErrorTitle'), 
        description: err instanceof Error ? err.message : tRoom('editForm.tryLater') 
      })
    })
    .finally(() => setLoading(false))
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">

      {/* ── Informações gerais ──────────────────────────────────────── */}
      <Section title={t('generalTitle')} icon="info">

        <div>
          <Label required>{t('nameLabel')}</Label>
          <input
            type="text"
            required
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            className={inputCls}
          />
        </div>

        <div>
          <Label>{t('descriptionLabel')}</Label>
          <textarea
            rows={3}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            className={`${inputCls} resize-none`}
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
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

        <div className="grid grid-cols-2 gap-4">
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

        <div className="grid grid-cols-2 gap-4">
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

      {/* ── Casa de banho ───────────────────────────────────────────── */}
      <Section title={t('bathroomTitle')} icon="bathtub">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Label required>{t('typeLabel')}</Label>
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
        <BedPicker value={bedsList} onChange={setBedsList} />
      </Section>

      {/* ── Serviços incluídos ──────────────────────────────────────── */}
      <Section title={t('servicesTitle')} icon="check_circle">
        <ServicesChecklist value={services} onChange={setServices} />
      </Section>

      {/* Footer */}
      <div className="flex gap-3 pb-8">
        <button
          type="submit"
          disabled={loading}
          className="bg-primary text-background px-8 py-2.5 rounded-xl font-semibold hover:opacity-90 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-sm"
        >
          {loading ? tCommon('saving') : tRoom('editForm.saveChanges')}
        </button>
        <Link
          href={`/dashboard/properties/${propertyId}/rooms`}
          className="px-6 py-2.5 rounded-xl font-semibold text-text-main border border-white/10 hover:bg-white/5 transition-colors text-sm"
        >
          {tCommon('cancel')}
        </Link>
      </div>
    </form>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const inputCls =
  'w-full border border-white/10 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary'

function Label({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block text-sm font-semibold text-text-main mb-1.5">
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
    <div className="bg-surface rounded-2xl border border-white/10 shadow-sm p-6 space-y-5">
      <h3 className="font-bold text-text-main flex items-center gap-2 text-sm uppercase tracking-wider">
        <span className="material-symbols-outlined text-primary text-lg">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  )
}
