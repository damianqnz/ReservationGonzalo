import { createManualBookingSchema, createReservationSchema } from '../bookingSchema'

const guestBody = {
  propertyId: 'p1',
  checkIn: '2030-03-10',
  checkOut: '2030-03-12',
  guestName: 'Ana Silva',
  guestEmail: 'ana@example.com',
  guestCount: 3,
  guestCountry: 'PT',
  acceptedTerms: true,
  acceptedPrivacy: true,
}

const manualBody = {
  propertyId: 'p1',
  guestName: 'Maria Silva',
  guestEmail: 'maria@example.com',
  guestCount: 3,
  checkIn: '2030-03-10',
  checkOut: '2030-03-12',
  pricePerNight: 80,
  paymentStatus: 'PAID',
}

describe('createReservationSchema — guest breakdown (S5)', () => {
  it('accepts adults + children when guestCount is their exact total', () => {
    const parsed = createReservationSchema.safeParse({ ...guestBody, adults: 2, children: 1 })
    expect(parsed.success).toBe(true)
  })

  it('rejects a guestCount that is not adults + children, pointing at guestCount', () => {
    const parsed = createReservationSchema.safeParse({ ...guestBody, adults: 2, children: 1, guestCount: 4 })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['guestCount'])
      expect(parsed.error.issues[0].message).toBe('guestCount must equal adults + children')
    }
  })

  it('derives the adults count from guestCount - children when only children is sent', () => {
    expect(createReservationSchema.safeParse({ ...guestBody, children: 1 }).success).toBe(true)
  })

  it('rejects a children count greater than the total, which cannot satisfy adults + children', () => {
    const parsed = createReservationSchema.safeParse({ ...guestBody, children: 4 })
    expect(parsed.success).toBe(false)
  })

  it('keeps legacy payloads without a breakdown working (all adults)', () => {
    expect(createReservationSchema.safeParse(guestBody).success).toBe(true)
  })

  it('rejects children equal to guestCount with no adults, so no booking without an adult is accepted', () => {
    const parsed = createReservationSchema.safeParse({ ...guestBody, children: 3 })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['adults'])
      expect(parsed.error.issues[0].message).toBe('At least 1 adult required')
    }
  })

  it('rejects a non-positive adults value', () => {
    const parsed = createReservationSchema.safeParse({
      ...guestBody,
      adults: 0,
      children: 3,
      guestCount: 3,
    })
    expect(parsed.success).toBe(false)
  })
})

describe('createManualBookingSchema — guest breakdown (S5)', () => {
  it('accepts adults + children when guestCount is their exact total', () => {
    expect(createManualBookingSchema.safeParse({ ...manualBody, adults: 2, children: 1 }).success).toBe(true)
  })

  it('rejects a guestCount that is not adults + children', () => {
    const parsed = createManualBookingSchema.safeParse({ ...manualBody, adults: 2, children: 1, guestCount: 5 })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['guestCount'])
    }
  })

  it('keeps legacy payloads without a breakdown working', () => {
    expect(createManualBookingSchema.safeParse(manualBody).success).toBe(true)
  })

  it('rejects children equal to guestCount with no adults', () => {
    const parsed = createManualBookingSchema.safeParse({ ...manualBody, children: 3 })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(parsed.error.issues[0].path).toEqual(['adults'])
      expect(parsed.error.issues[0].message).toBe('At least 1 adult required')
    }
  })
})
