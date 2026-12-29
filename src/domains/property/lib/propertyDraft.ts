export interface PropertyDraftForm {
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

export interface PropertySpaceConfig {
  bedsList: string[]
  services: string[]
}

export type PropertyDraftField = keyof PropertyDraftForm
export type PropertyDraftErrors = Partial<Record<PropertyDraftField, string>>

export type DraftSavePlan =
  | { method: 'POST'; url: '/api/properties'; body: Record<string, unknown> }
  | { method: 'PATCH'; url: string; body: Record<string, unknown> }

export type StatusPatchPlan = {
  method: 'PATCH'
  url: string
  body: { status: 'ACTIVE' | 'DRAFT' }
}

export const PROPERTY_DRAFT_INITIAL: PropertyDraftForm = {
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

const PROPERTY_TYPES = ['APARTMENT', 'HOUSE', 'VILLA', 'STUDIO', 'ROOM'] as const
const CANCELLATION_POLICIES = ['FLEXIBLE', 'MODERATE', 'STRICT'] as const
const ARRIVAL_TYPES = ['autonomous', 'guided'] as const

function textOrUndefined(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

function textOrNull(value: string): string | null {
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function numberOr(value: string, fallback: number): number {
  return Number(value) || fallback
}

export function generateSlug(val: string): string {
  return val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}

/** Create payload for the wizard. The property is ALWAYS created as DRAFT. */
export function buildPropertyCreatePayload(
  form: PropertyDraftForm,
  space: PropertySpaceConfig,
): Record<string, unknown> {
  return {
    title: form.title.trim(),
    slug: form.slug.trim(),
    description: form.description.trim(),
    type: form.type,
    status: 'DRAFT',
    address: form.address.trim(),
    city: form.city.trim(),
    country: form.country || 'PT',
    zipCode: textOrUndefined(form.zipCode),
    maxGuests: Number(form.maxGuests),
    bedrooms: Number(form.bedrooms),
    bathrooms: Number(form.bathrooms),
    beds: Number(form.beds),
    area: form.area ? Number(form.area) : undefined,
    pricePerNight: Number(form.pricePerNight),
    cleaningFee: numberOr(form.cleaningFee, 0),
    securityDeposit: numberOr(form.securityDeposit, 0),
    checkInTime: form.checkInTime || '15:00',
    checkOutTime: form.checkOutTime || '11:00',
    minNights: numberOr(form.minNights, 1),
    maxNights: numberOr(form.maxNights, 365),
    cancellationPolicy: form.cancellationPolicy,
    hasRooms: form.hasRooms,
    bathroomType: !form.hasRooms ? form.bathroomType : undefined,
    bedsConfig: !form.hasRooms && space.bedsList.length > 0 ? JSON.stringify(space.bedsList) : undefined,
    services: !form.hasRooms && space.services.length > 0 ? JSON.stringify(space.services) : undefined,
    arrivalType: form.arrivalType,
    floors: numberOr(form.floors, 1),
    hasElevator: form.hasElevator,
    towelsIncluded: form.towelsIncluded,
    petsAllowed: form.petsAllowed,
    childrenAllowed: form.childrenAllowed,
    smokingAllowed: form.smokingAllowed,
    spaceDescription: textOrUndefined(form.spaceDescription),
    accessInfo: textOrUndefined(form.accessInfo),
    interactionInfo: textOrUndefined(form.interactionInfo),
    additionalInfo: textOrUndefined(form.additionalInfo),
    parkingInfo: textOrUndefined(form.parkingInfo),
    extraServices: textOrUndefined(form.extraServices),
    houseRules: textOrUndefined(form.houseRules),
    cancellationDays: numberOr(form.cancellationDays, 0),
    licenseNumber: textOrUndefined(form.licenseNumber),
    hostDescription: textOrUndefined(form.hostDescription),
  }
}

/** Update payload used when a draft already exists (never sends create-only fields). */
export function buildPropertyUpdatePayload(
  form: PropertyDraftForm,
  space: PropertySpaceConfig,
): Record<string, unknown> {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    type: form.type,
    address: form.address.trim(),
    city: form.city.trim(),
    zipCode: textOrNull(form.zipCode),
    maxGuests: Number(form.maxGuests),
    bedrooms: Number(form.bedrooms),
    bathrooms: Number(form.bathrooms),
    beds: Number(form.beds),
    area: form.area ? Number(form.area) : undefined,
    pricePerNight: Number(form.pricePerNight),
    cleaningFee: numberOr(form.cleaningFee, 0),
    securityDeposit: numberOr(form.securityDeposit, 0),
    checkInTime: form.checkInTime || '15:00',
    checkOutTime: form.checkOutTime || '11:00',
    minNights: numberOr(form.minNights, 1),
    maxNights: numberOr(form.maxNights, 365),
    cancellationPolicy: form.cancellationPolicy,
    ...(!form.hasRooms
      ? {
          bedsConfig: JSON.stringify(space.bedsList),
          bathroomType: form.bathroomType,
          services: JSON.stringify(space.services),
        }
      : {}),
    arrivalType: form.arrivalType || null,
    floors: form.floors ? Number(form.floors) : null,
    hasElevator: form.hasElevator,
    towelsIncluded: form.towelsIncluded,
    petsAllowed: form.petsAllowed,
    childrenAllowed: form.childrenAllowed,
    smokingAllowed: form.smokingAllowed,
    spaceDescription: textOrNull(form.spaceDescription),
    accessInfo: textOrNull(form.accessInfo),
    interactionInfo: textOrNull(form.interactionInfo),
    additionalInfo: textOrNull(form.additionalInfo),
    parkingInfo: textOrNull(form.parkingInfo),
    extraServices: textOrNull(form.extraServices),
    houseRules: textOrNull(form.houseRules),
    cancellationDays: numberOr(form.cancellationDays, 0),
    licenseNumber: textOrNull(form.licenseNumber),
    hostDescription: textOrNull(form.hostDescription),
  }
}

function validateCreatePayload(payload: Record<string, unknown>): PropertyDraftErrors {
  const errors: PropertyDraftErrors = {}

  const title = payload.title as string
  if (!title) errors.title = 'titleRequired'
  else if (title.length < 3 || title.length > 200) errors.title = 'titleInvalid'

  const slug = payload.slug as string
  if (!slug) errors.slug = 'slugRequired'
  else if (slug.length < 3 || slug.length > 200 || !/^[a-z0-9-]+$/.test(slug)) {
    errors.slug = 'slugInvalid'
  }

  const description = payload.description as string
  if (!description) errors.description = 'descriptionRequired'
  else if (description.length < 10 || description.length > 5000) {
    errors.description = 'descriptionInvalid'
  }

  if (!PROPERTY_TYPES.includes(payload.type as (typeof PROPERTY_TYPES)[number])) {
    errors.type = 'typeInvalid'
  }

  const address = payload.address as string
  if (!address) errors.address = 'addressRequired'
  else if (address.length < 5 || address.length > 300) errors.address = 'addressInvalid'

  const city = payload.city as string
  if (!city) errors.city = 'cityRequired'
  else if (city.length < 2 || city.length > 100) errors.city = 'cityInvalid'

  const country = payload.country as string | undefined
  if (country !== undefined && country.length !== 2) errors.country = 'countryInvalid'

  const zipCode = payload.zipCode as string | undefined
  if (zipCode !== undefined && zipCode.length > 20) errors.zipCode = 'zipInvalid'

  const maxGuests = payload.maxGuests as number
  if (!Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 50) {
    errors.maxGuests = 'maxGuestsInvalid'
  }

  const bedrooms = payload.bedrooms as number
  if (!Number.isInteger(bedrooms) || bedrooms < 0 || bedrooms > 50) {
    errors.bedrooms = 'bedroomsInvalid'
  }

  const bathrooms = payload.bathrooms as number
  if (!Number.isInteger(bathrooms) || bathrooms < 0 || bathrooms > 50) {
    errors.bathrooms = 'bathroomsInvalid'
  }

  const beds = payload.beds as number
  if (!Number.isInteger(beds) || beds < 1 || beds > 50) errors.beds = 'bedsInvalid'

  const area = payload.area as number | undefined
  if (area !== undefined && (!Number.isFinite(area) || area <= 0)) errors.area = 'areaInvalid'

  const price = payload.pricePerNight as number
  if (!Number.isFinite(price) || price <= 0) errors.pricePerNight = 'priceInvalid'

  const cleaningFee = payload.cleaningFee as number
  if (!Number.isFinite(cleaningFee) || cleaningFee < 0) errors.cleaningFee = 'cleaningFeeInvalid'

  const deposit = payload.securityDeposit as number
  if (!Number.isFinite(deposit) || deposit < 0) errors.securityDeposit = 'depositInvalid'

  const minNights = payload.minNights as number
  const maxNights = payload.maxNights as number
  const minValid = Number.isInteger(minNights) && minNights >= 1
  const maxValid = Number.isInteger(maxNights) && maxNights >= 1
  if (!minValid) errors.minNights = 'minNightsInvalid'
  if (!maxValid) errors.maxNights = 'maxNightsInvalid'
  if (minValid && maxValid && minNights > maxNights) errors.minNights = 'stayLimitsInvalid'

  if (!CANCELLATION_POLICIES.includes(payload.cancellationPolicy as (typeof CANCELLATION_POLICIES)[number])) {
    errors.cancellationPolicy = 'cancellationPolicyInvalid'
  }

  const arrivalType = payload.arrivalType as string | undefined
  if (arrivalType !== undefined && !ARRIVAL_TYPES.includes(arrivalType as (typeof ARRIVAL_TYPES)[number])) {
    errors.arrivalType = 'arrivalTypeInvalid'
  }

  const floors = payload.floors as number | undefined
  if (floors !== undefined && (!Number.isInteger(floors) || floors < 1 || floors > 20)) {
    errors.floors = 'floorsInvalid'
  }

  const cancellationDays = payload.cancellationDays as number | undefined
  if (
    cancellationDays !== undefined &&
    (!Number.isInteger(cancellationDays) || cancellationDays < 0)
  ) {
    errors.cancellationDays = 'cancellationDaysInvalid'
  }

  const limits: [PropertyDraftField, number][] = [
    ['spaceDescription', 5000],
    ['accessInfo', 5000],
    ['interactionInfo', 5000],
    ['additionalInfo', 5000],
    ['parkingInfo', 2000],
    ['extraServices', 2000],
    ['houseRules', 5000],
    ['licenseNumber', 100],
    ['hostDescription', 5000],
  ]
  for (const [field, max] of limits) {
    const value = payload[field] as string | undefined
    if (value !== undefined && value.length > max) errors[field] = 'textTooLong'
  }

  return errors
}

const STEP_FIELDS: Record<1 | 2 | 3, PropertyDraftField[]> = {
  1: ['title', 'slug', 'description', 'type', 'maxGuests', 'bedrooms', 'bathrooms', 'beds', 'area'],
  2: [
    'address', 'city', 'country', 'zipCode', 'arrivalType', 'floors',
    'spaceDescription', 'accessInfo', 'interactionInfo', 'additionalInfo',
    'licenseNumber', 'hostDescription',
  ],
  3: [
    'pricePerNight', 'cleaningFee', 'securityDeposit', 'checkInTime', 'checkOutTime',
    'minNights', 'maxNights', 'cancellationPolicy', 'cancellationDays',
    'parkingInfo', 'extraServices', 'houseRules',
  ],
}

export function validatePropertyDraft(
  form: PropertyDraftForm,
  space: PropertySpaceConfig,
): PropertyDraftErrors {
  return validateCreatePayload(buildPropertyCreatePayload(form, space))
}

export function validatePropertyDraftStep(
  step: 1 | 2 | 3,
  form: PropertyDraftForm,
  space: PropertySpaceConfig,
): PropertyDraftErrors {
  const all = validatePropertyDraft(form, space)
  const filtered: PropertyDraftErrors = {}
  for (const field of STEP_FIELDS[step]) {
    if (all[field]) filtered[field] = all[field]
  }
  return filtered
}

/** Creates the draft once; later saves update that same property instead of duplicating it. */
export function planPropertySave(
  propertyId: string | null,
  form: PropertyDraftForm,
  space: PropertySpaceConfig,
): DraftSavePlan {
  if (!propertyId) {
    return {
      method: 'POST',
      url: '/api/properties',
      body: buildPropertyCreatePayload(form, space),
    }
  }
  return {
    method: 'PATCH',
    url: `/api/properties/${propertyId}`,
    body: buildPropertyUpdatePayload(form, space),
  }
}

export function planStatusPatch(
  propertyId: string,
  action: 'publish' | 'unpublish',
): StatusPatchPlan {
  return {
    method: 'PATCH',
    url: `/api/properties/${propertyId}`,
    body: { status: action === 'publish' ? 'ACTIVE' : 'DRAFT' },
  }
}
