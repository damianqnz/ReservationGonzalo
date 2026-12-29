import { createPropertySchema } from '@/domains/property/validations/propertySchema'
import {
  PROPERTY_DRAFT_INITIAL,
  buildPropertyCreatePayload,
  buildPropertyUpdatePayload,
  generateSlug,
  planPropertySave,
  planStatusPatch,
  validatePropertyDraft,
  validatePropertyDraftStep,
  type PropertyDraftForm,
  type PropertySpaceConfig,
} from '@/domains/property/lib/propertyDraft'

const EMPTY_SPACE: PropertySpaceConfig = { bedsList: [], services: [] }

const VALID: PropertyDraftForm = {
  ...PROPERTY_DRAFT_INITIAL,
  title: 'Casa M&O',
  slug: 'casa-mo',
  description: 'Casa ampla junto ao mar em Lisboa',
  address: 'Rua Principal 12',
  city: 'Lisboa',
  pricePerNight: '120',
  maxGuests: '4',
  bedrooms: '2',
  bathrooms: '1',
  beds: '3',
  type: 'APARTMENT',
}

function form(overrides: Partial<PropertyDraftForm> = {}): PropertyDraftForm {
  return { ...VALID, ...overrides }
}

describe('property draft creation (S4)', () => {
  it('always creates the property as DRAFT, with or without rooms', () => {
    const withoutRooms = buildPropertyCreatePayload(form({ hasRooms: false }), EMPTY_SPACE)
    const withRooms = buildPropertyCreatePayload(form({ hasRooms: true }), EMPTY_SPACE)

    expect(withoutRooms.status).toBe('DRAFT')
    expect(withRooms.status).toBe('DRAFT')
    expect(createPropertySchema.safeParse(withoutRooms).success).toBe(true)
    expect(createPropertySchema.safeParse(withRooms).success).toBe(true)
  })

  it('keeps every field the create flow collects', () => {
    const payload = buildPropertyCreatePayload(
      form({
        area: '95',
        cleaningFee: '35',
        securityDeposit: '150',
        zipCode: '1200-011',
        arrivalType: 'guided',
        floors: '3',
        hasElevator: true,
        towelsIncluded: true,
        petsAllowed: true,
        childrenAllowed: false,
        smokingAllowed: true,
        spaceDescription: ' Sala ampla ',
        accessInfo: ' Entrada pela porta azul ',
        interactionInfo: ' Disponível por telefone ',
        additionalInfo: ' Metro a 5 minutos ',
        parkingInfo: ' Garagem no edifício ',
        extraServices: ' Pequeno-almoço ',
        houseRules: ' Sem festas ',
        cancellationDays: '3',
        licenseNumber: 'AL-123',
        hostDescription: ' Anfitrião local ',
      } as Partial<PropertyDraftForm>),
      { bedsList: ['Duplo Deluxe'], services: ['WiFi'] },
    )

    expect(payload).toMatchObject({
      title: 'Casa M&O',
      slug: 'casa-mo',
      description: 'Casa ampla junto ao mar em Lisboa',
      address: 'Rua Principal 12',
      city: 'Lisboa',
      country: 'PT',
      zipCode: '1200-011',
      maxGuests: 4,
      bedrooms: 2,
      bathrooms: 1,
      beds: 3,
      area: 95,
      pricePerNight: 120,
      cleaningFee: 35,
      securityDeposit: 150,
      checkInTime: '15:00',
      checkOutTime: '11:00',
      minNights: 1,
      maxNights: 365,
      cancellationPolicy: 'FLEXIBLE',
      hasRooms: false,
      bathroomType: 'private',
      bedsConfig: JSON.stringify(['Duplo Deluxe']),
      services: JSON.stringify(['WiFi']),
      arrivalType: 'guided',
      floors: 3,
      hasElevator: true,
      towelsIncluded: true,
      petsAllowed: true,
      childrenAllowed: false,
      smokingAllowed: true,
      spaceDescription: 'Sala ampla',
      accessInfo: 'Entrada pela porta azul',
      interactionInfo: 'Disponível por telefone',
      additionalInfo: 'Metro a 5 minutos',
      parkingInfo: 'Garagem no edifício',
      extraServices: 'Pequeno-almoço',
      houseRules: 'Sem festas',
      cancellationDays: 3,
      licenseNumber: 'AL-123',
      hostDescription: 'Anfitrião local',
    })
  })

  it('never creates a second property when going back through the wizard', () => {
    const first = planPropertySave(null, form(), EMPTY_SPACE)
    expect(first).toMatchObject({ method: 'POST', url: '/api/properties' })
    expect(first.body.status).toBe('DRAFT')

    const backAndContinue = planPropertySave('prop-1', form({ title: 'Casa M&O atualizada' }), EMPTY_SPACE)
    const secondBackAndContinue = planPropertySave('prop-1', form({ pricePerNight: '150' }), EMPTY_SPACE)

    expect(backAndContinue.method).toBe('PATCH')
    expect(backAndContinue.url).toBe('/api/properties/prop-1')
    expect(secondBackAndContinue.method).toBe('PATCH')
    expect(secondBackAndContinue.url).toBe('/api/properties/prop-1')
    expect(backAndContinue.body.status).toBeUndefined()
    expect(secondBackAndContinue.body.status).toBeUndefined()
    expect(backAndContinue.body.title).toBe('Casa M&O atualizada')
    expect(secondBackAndContinue.body.pricePerNight).toBe(150)
  })

  it('builds an update payload without create-only fields', () => {
    const payload = buildPropertyUpdatePayload(form(), EMPTY_SPACE)
    expect(payload.slug).toBeUndefined()
    expect(payload.country).toBeUndefined()
    expect(payload.hasRooms).toBeUndefined()
    expect(payload.status).toBeUndefined()
  })

  it('publish and unpublish use the status PATCH with explicit targets', () => {
    expect(planStatusPatch('prop-1', 'publish')).toEqual({
      method: 'PATCH',
      url: '/api/properties/prop-1',
      body: { status: 'ACTIVE' },
    })
    expect(planStatusPatch('prop-1', 'unpublish')).toEqual({
      method: 'PATCH',
      url: '/api/properties/prop-1',
      body: { status: 'DRAFT' },
    })
  })

  it('generates URL-safe slugs from titles', () => {
    expect(generateSlug('Apartamento São Bento — Lisboa')).toBe('apartamento-sao-bento-lisboa')
    expect(createPropertySchema.safeParse(
      buildPropertyCreatePayload(form({ slug: generateSlug('Apartamento São Bento — Lisboa') }), EMPTY_SPACE),
    ).success).toBe(true)
  })
})

describe('client validation parity with createPropertySchema (S4)', () => {
  const cases: [string, Partial<PropertyDraftForm>][] = [
    ['valid', {}],
    ['title too short', { title: 'ab' }],
    ['title too long', { title: 'a'.repeat(201) }],
    ['slug invalid chars', { slug: 'Casa M&O' }],
    ['slug too short', { slug: 'ab' }],
    ['description too short', { description: 'curta' }],
    ['description too long', { description: 'a'.repeat(5001) }],
    ['address too short', { address: 'Rua' }],
    ['city too short', { city: 'L' }],
    ['zip too long', { zipCode: '1'.repeat(21) }],
    ['type invalid', { type: 'CASTLE' }],
    ['maxGuests zero', { maxGuests: '0' }],
    ['maxGuests not integer', { maxGuests: '2.5' }],
    ['maxGuests too high', { maxGuests: '51' }],
    ['bedrooms negative', { bedrooms: '-1' }],
    ['bathrooms too high', { bathrooms: '51' }],
    ['beds zero', { beds: '0' }],
    ['area zero', { area: '0' }],
    ['price zero', { pricePerNight: '0' }],
    ['price negative', { pricePerNight: '-5' }],
    ['cleaning fee negative', { cleaningFee: '-1' }],
    ['deposit negative', { securityDeposit: '-1' }],
    ['min nights above max nights', { minNights: '10', maxNights: '3' }],
    ['floors above max', { floors: '21' }],
    ['invalid arrival type', { arrivalType: 'teleport' }],
    ['invalid cancellation policy', { cancellationPolicy: 'ANY' }],
    ['cancellation days negative', { cancellationDays: '-2' }],
    ['space description too long', { spaceDescription: 'a'.repeat(5001) }],
    ['access info too long', { accessInfo: 'a'.repeat(5001) }],
    ['interaction info too long', { interactionInfo: 'a'.repeat(5001) }],
    ['additional info too long', { additionalInfo: 'a'.repeat(5001) }],
    ['parking info too long', { parkingInfo: 'a'.repeat(2001) }],
    ['extra services too long', { extraServices: 'a'.repeat(2001) }],
    ['house rules too long', { houseRules: 'a'.repeat(5001) }],
    ['license too long', { licenseNumber: 'a'.repeat(101) }],
    ['host description too long', { hostDescription: 'a'.repeat(5001) }],
    ['valid without optional fields', {
      zipCode: '',
      area: '',
      cleaningFee: '0',
      securityDeposit: '0',
      spaceDescription: '',
      accessInfo: '',
      interactionInfo: '',
      additionalInfo: '',
      parkingInfo: '',
      extraServices: '',
      houseRules: '',
      licenseNumber: '',
      hostDescription: '',
    }],
    ['valid with rooms flag', { hasRooms: true }],
  ]

  it.each(cases)('matches the API schema for %s', (_label, overrides) => {
    const draft = form(overrides)
    const payload = buildPropertyCreatePayload(draft, EMPTY_SPACE)
    const apiValid = createPropertySchema.safeParse(payload).success
    const clientErrors = validatePropertyDraft(draft, EMPTY_SPACE)
    const clientValid = Object.keys(clientErrors).length === 0

    expect(clientValid).toBe(apiValid)
  })

  it('reports the field that failed for step validation', () => {
    const errors = validatePropertyDraftStep(1, form({ title: 'x', slug: 'Bad Slug' }), EMPTY_SPACE)
    expect(errors.title).toBeTruthy()
    expect(errors.slug).toBeTruthy()
    expect(errors.pricePerNight).toBeUndefined()

    const step3 = validatePropertyDraftStep(3, form({ pricePerNight: '0' }), EMPTY_SPACE)
    expect(step3.pricePerNight).toBeTruthy()
    expect(step3.title).toBeUndefined()
  })
})
