import type { PropertyDraftErrors, PropertyDraftForm } from '@/domains/property/lib/propertyDraft'

export type SetDraftField = <K extends keyof PropertyDraftForm>(
  field: K,
  value: PropertyDraftForm[K],
) => void

export interface DraftStepProps {
  form: PropertyDraftForm
  errors: PropertyDraftErrors
  setField: SetDraftField
}

export interface RoomDraft {
  localId: string
  id?: string
  name: string
  type: string
  pricePerNight: number
  maxGuests: number
  bathroomType: string
  bedsList: string[]
  services: string[]
}
