'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { BedDouble, Plus, Trash2 } from 'lucide-react'
import InlineRoomForm, { ROOM_TYPE_KEY } from './InlineRoomForm'
import { WizardCard } from './Field'
import type { RoomDraft } from './types'
import type { PropertyDraftForm } from '@/domains/property/lib/propertyDraft'

const TYPE_KEYS: Record<string, 'typeApartment' | 'typeHouse' | 'typeVilla' | 'typeStudio' | 'typeRoom'> = {
  APARTMENT: 'typeApartment',
  HOUSE: 'typeHouse',
  VILLA: 'typeVilla',
  STUDIO: 'typeStudio',
  ROOM: 'typeRoom',
}

export default function StepReview({
  form,
  rooms,
  setRooms,
  propertyId,
}: {
  form: PropertyDraftForm
  rooms: RoomDraft[]
  setRooms: React.Dispatch<React.SetStateAction<RoomDraft[]>>
  propertyId: string
}) {
  const t = useTranslations('Dashboard.newProperty')
  const tCommon = useTranslations('Dashboard.common')
  const [showRoomForm, setShowRoomForm] = useState(rooms.length === 0)

  const typeKey = TYPE_KEYS[form.type]

  return (
    <div className="space-y-5 min-w-0">
      <WizardCard title={t('propertyTitle')}>
        <p className="font-display text-2xl text-text-main break-words">{form.title}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm text-text-main [&>*]:min-w-0">
          <p className="break-words">{t('locationLine', { value: `${form.city}, ${form.country}` })}</p>
          <p className="break-words">
            {t('basePriceLine', { value: t('pricePerNight', { price: form.pricePerNight }) })}
          </p>
          <p className="break-words">
            {t('occupancyLine', { value: t('upToGuests', { count: form.maxGuests }) })}
          </p>
          <p className="break-words">
            {t('typeLine', { value: typeKey ? t(typeKey) : form.type })}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-wash px-4 py-3 text-sm text-text-muted break-words">
          {t('reviewDraftNote')}
        </div>
      </WizardCard>

      {form.hasRooms && (
        <WizardCard title={t('roomsReviewTitle', { count: rooms.length })} icon={BedDouble}>
          {rooms.length === 0 && (
            <p className="text-xs text-text-muted break-words">
              {t('roomsRequiredToPublish')}
            </p>
          )}

          {rooms.length > 0 && (
            <div className="divide-y divide-line min-w-0">
              {rooms.map((room) => (
                <div
                  key={room.localId}
                  className="flex items-center justify-between gap-3 py-3 text-sm min-w-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-text-main break-words">{room.name}</p>
                    <p className="text-xs text-text-muted break-words">
                      {ROOM_TYPE_KEY[room.type]
                        ? tCommon(`roomType.${ROOM_TYPE_KEY[room.type]}`)
                        : room.type}{' '}
                      · {t('pricePerNight', { price: String(room.pricePerNight) })} ·{' '}
                      {t('guestsCount', { count: room.maxGuests })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRooms((prev) => prev.filter((r) => r.localId !== room.localId))}
                    aria-label={tCommon('delete')}
                    className="shrink-0 rounded-lg p-2 text-text-muted transition-colors hover:bg-red-500/10 hover:text-red-400"
                  >
                    <Trash2 aria-hidden="true" size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {rooms.length === 0 && !showRoomForm && (
            <p className="text-sm text-text-muted">{t('noRooms')}</p>
          )}

          {showRoomForm ? (
            <InlineRoomForm
              propertyId={propertyId}
              roomsCount={rooms.length}
              onSaved={(room) => {
                setRooms((prev) => [...prev, room])
                setShowRoomForm(false)
              }}
              onCancel={() => setShowRoomForm(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setShowRoomForm(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-medium text-text-main transition-colors hover:bg-wash sm:w-auto"
            >
              <Plus aria-hidden="true" size={16} />
              {t('newRoomTitle')}
            </button>
          )}
        </WizardCard>
      )}
    </div>
  )
}
