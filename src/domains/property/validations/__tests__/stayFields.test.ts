import { createPropertySchema, updatePropertySchema } from '../propertySchema'

describe('updatePropertySchema stay fields (S3)', () => {
  it('keeps the fields the public page shows', () => {
    const fields = {
      checkInTime: '16:30',
      checkOutTime: '10:00',
      cancellationPolicy: 'STRICT',
      minNights: 2,
      maxNights: 14,
      securityDeposit: 150,
    }
    expect(updatePropertySchema.parse(fields)).toEqual(fields)
  })

  it.each([
    { checkInTime: '25:00' },
    { checkOutTime: 'noon' },
    { cancellationPolicy: 'NONE' },
    { minNights: 0 },
    { maxNights: 1.5 },
    { securityDeposit: -1 },
    { minNights: 5, maxNights: 4 },
  ])('rejects %j', (input) => {
    expect(updatePropertySchema.safeParse(input).success).toBe(false)
  })

  it('accepts minNights equal to maxNights', () => {
    expect(updatePropertySchema.safeParse({ minNights: 4, maxNights: 4 }).success).toBe(true)
  })

  it('accepts the empty values the dashboard edit form sends', () => {
    const empty = {
      zipCode: null, latitude: null, longitude: null, arrivalType: null, floors: null,
      spaceDescription: null, accessInfo: null, interactionInfo: null, additionalInfo: null,
      parkingInfo: null, extraServices: null, houseRules: null, licenseNumber: null,
      hostDescription: null,
    }
    expect(updatePropertySchema.parse(empty)).toEqual(empty)
  })

  it('rejects a new property whose minimum stay exceeds the maximum', () => {
    const base = {
      title: 'Casa', slug: 'casa', description: 'A long enough description', address: 'Rua 123',
      city: 'Lisboa', maxGuests: 2, bedrooms: 1, bathrooms: 1, beds: 1, pricePerNight: 50,
    }
    expect(createPropertySchema.safeParse({ ...base, minNights: 9, maxNights: 3 }).success).toBe(false)
    expect(createPropertySchema.safeParse(base).success).toBe(true)
  })
})
