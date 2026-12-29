import { availabilityRangeSchema, createManualBookingSchema, createReservationSchema } from '../bookingSchema'

const guest = { propertyId: 'p1', guestName: 'Ana', guestEmail: 'a@b.pt', guestCount: 1 }
const online = { ...guest, guestCountry: 'PT', acceptedTerms: true, acceptedPrivacy: true }
const manual = { ...guest, pricePerNight: 100, paymentStatus: 'PAID' }

const cases = [
  ['online', createReservationSchema, online],
  ['manual', createManualBookingSchema, manual],
] as const

describe.each(cases)('%s booking dates (S10)', (_name, schema, base) => {
  const parse = (checkIn: string, checkOut: string) => schema.safeParse({ ...base, checkIn, checkOut }).success

  it.each([
    ['2027-02-30', '2027-03-05'],
    ['2027-02-27', '2027-02-29'],
    ['2027-04-31T00:00:00.000Z', '2027-05-05'],
    ['nonsense', '2027-05-05'],
  ])('rejects the impossible date in %s → %s', (checkIn, checkOut) => {
    expect(parse(checkIn, checkOut)).toBe(false)
  })

  it('accepts real dates, plain or with a time', () => {
    expect(parse('2028-02-29', '2028-03-02')).toBe(true)
    expect(parse('2027-05-01T00:00:00.000Z', '2027-05-03T00:00:00.000Z')).toBe(true)
  })

  it('accepts 730 nights and rejects 731', () => {
    expect(parse('2027-01-01', '2028-12-31')).toBe(true)
    expect(parse('2027-01-01', '2029-01-01')).toBe(false)
  })
})

it('availability ranges reject impossible dates', () => {
  expect(availabilityRangeSchema.safeParse({ startDate: '2027-02-30', endDate: '2027-03-05' }).success).toBe(false)
  expect(availabilityRangeSchema.safeParse({ startDate: '2027-02-27', endDate: '2027-03-05' }).success).toBe(true)
})
