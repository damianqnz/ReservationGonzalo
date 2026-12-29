'use client'

import { useState } from 'react'
import { sileo } from 'sileo'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import BedPicker from '@/domains/room/components/BedPicker'
import ServicesChecklist from '@/domains/room/components/ServicesChecklist'
import { Field, inputClass, selectClass } from './Field'
import type { RoomDraft } from './types'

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

export const ROOM_TYPE_KEY: Record<string, (typeof ROOM_TYPES)[number]['key']> = Object.fromEntries(
  ROOM_TYPES.map((roomType) => [roomType.value, roomType.key]),
)

export default function InlineRoomForm({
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
        setError(typeof json.error === 'string' && json.error ? json.error : t('saveRoomError'))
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
      setName('')
      setPrice('')
      setMaxGuests('2')
      setBedrooms('1')
      setBathrooms('1')
      setBathroomType('private')
      setBedsList([])
      setServices([])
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

  return (
    <div className="space-y-4 rounded-2xl border border-line bg-background p-4 sm:p-5 min-w-0">
      <h4 className="font-display text-lg text-text-main break-words">{t('newRoomTitle')}</h4>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
        <Field htmlFor="new-room-name" label={t('roomNameLabel')} required>
          <input
            id="new-room-name"
            className={inputClass}
            placeholder={t('roomNamePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field htmlFor="new-room-type" label={t('roomTypeLabel')}>
          <select
            id="new-room-type"
            className={selectClass}
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {ROOM_TYPES.map((roomType) => (
              <option key={roomType.value} value={roomType.value}>
                {tCommon(`roomType.${roomType.key}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field htmlFor="new-room-price" label={t('priceLabelRoom')} required>
          <input
            id="new-room-price"
            className={inputClass}
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </Field>
        <Field htmlFor="new-room-guests" label={t('maxGuestsLabel')}>
          <input
            id="new-room-guests"
            className={inputClass}
            type="number"
            inputMode="numeric"
            min={1}
            value={maxGuests}
            onChange={(e) => setMaxGuests(e.target.value)}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
        <Field htmlFor="new-room-bedrooms" label={t('bedroomsLabel')}>
          <input
            id="new-room-bedrooms"
            className={inputClass}
            type="number"
            inputMode="numeric"
            min={0}
            max={20}
            value={bedrooms}
            onChange={(e) => setBedrooms(e.target.value)}
          />
        </Field>
        <Field htmlFor="new-room-bathrooms" label={t('bathroomsLabel')}>
          <input
            id="new-room-bathrooms"
            className={inputClass}
            type="number"
            inputMode="numeric"
            min={1}
            max={20}
            value={bathrooms}
            onChange={(e) => setBathrooms(e.target.value)}
          />
        </Field>
      </div>

      <Field htmlFor="new-room-bathroom-type" label={t('bathroomTitle')}>
        <select
          id="new-room-bathroom-type"
          className={selectClass}
          value={bathroomType}
          onChange={(e) => setBathroomType(e.target.value)}
        >
          <option value="private">{tCommon('bathroomType.private')}</option>
          <option value="shared">{tCommon('bathroomType.shared')}</option>
        </select>
      </Field>

      <div className="min-w-0">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">
          {t('bedsTitle')}
        </p>
        <div className="min-w-0 [&_select]:min-w-0">
          <BedPicker value={bedsList} onChange={setBedsList} />
        </div>
      </div>

      <details className="group min-w-0">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-text-main">
          {t('servicesTitle')}
        </summary>
        <div className="mt-3 min-w-0 [&_select]:min-w-0">
          <ServicesChecklist value={services} onChange={setServices} />
        </div>
      </details>

      {error && (
        <p role="alert" className="text-sm text-red-400 break-words">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-xl border border-line px-5 py-2 text-sm font-medium text-text-main transition-colors hover:bg-wash"
        >
          {tCommon('cancel')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="ml-auto flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-medium text-background transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
        >
          {saving ? (
            t('saving')
          ) : (
            <>
              <Plus aria-hidden="true" size={16} />
              {t('addRoom', { type: roomTypeKey ? tCommon(`roomType.${roomTypeKey}`) : type })}
            </>
          )}
        </button>
      </div>
    </div>
  )
}
