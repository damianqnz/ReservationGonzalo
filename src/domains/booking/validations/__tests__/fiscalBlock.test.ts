import { createReservationSchema } from '../bookingSchema'

const body = {
  propertyId: 'p1',
  checkIn: '2027-03-01',
  checkOut: '2027-03-04',
  guestName: 'Ana',
  guestEmail: 'ana@example.com',
  guestCount: 2,
  guestCountry: 'PT',
  acceptedTerms: true,
  acceptedPrivacy: true,
}

describe('createReservationSchema — fiscal block', () => {
  it('passes without one and adds nothing', () => {
    expect(createReservationSchema.parse(body)).not.toHaveProperty('fiscal')
  })

  it('normalizes a full block', () => {
    const parsed = createReservationSchema.parse({
      ...body,
      fiscal: { name: ' Ana Silva ', taxNumber: 'PT 501 964 843', country: 'PT' },
    })
    expect(parsed.fiscal).toEqual({ name: 'Ana Silva', taxNumber: '501964843', country: 'PT' })
  })

  it('takes a fiscal name of 100 characters, the InvoiceXpress limit, and rejects 101', () => {
    const fiscal = (length: number) => ({ name: 'a'.repeat(length), taxNumber: '501964843', country: 'PT' })
    expect(createReservationSchema.safeParse({ ...body, fiscal: fiscal(100) }).success).toBe(true)
    const result = createReservationSchema.safeParse({ ...body, fiscal: fiscal(101) })
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual(['fiscal.name'])
  })

  it.each([
    ['empty', {}],
    ['partial', { name: 'Ana Silva', country: 'PT' }],
    ['null', null],
    ['invalid NIF', { name: 'Ana Silva', taxNumber: '501964844', country: 'PT' }],
  ])('rejects the %s block', (_case, fiscal) => {
    const result = createReservationSchema.safeParse({ ...body, fiscal })
    expect(result.success).toBe(false)
    expect(result.error?.issues.every((i) => i.path[0] === 'fiscal')).toBe(true)
  })
})
