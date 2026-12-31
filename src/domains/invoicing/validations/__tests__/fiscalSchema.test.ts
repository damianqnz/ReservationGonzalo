import { fiscalDataSchema } from '../fiscalSchema'

const full = {
  name: 'Ana Silva',
  taxNumber: '501964843',
  address: 'Rua das Flores 1',
  postalCode: '2775-000',
  city: 'Parede',
  country: 'PT',
}

describe('fiscalDataSchema', () => {
  it('accepts a full block', () => {
    expect(fiscalDataSchema.parse(full)).toEqual(full)
  })

  it('trims every field, uppercases the country and drops the empty optional ones', () => {
    expect(
      fiscalDataSchema.parse({
        name: '  Ana Silva ',
        taxNumber: ' PT 501 964 843 ',
        address: '   ',
        postalCode: '',
        city: ' Parede ',
        country: ' pt ',
      }),
    ).toEqual({ name: 'Ana Silva', taxNumber: '501964843', city: 'Parede', country: 'PT' })
  })

  it('accepts a foreign tax number', () => {
    expect(fiscalDataSchema.parse({ name: 'Acme SL', taxNumber: 'es b-12345678', country: 'ES' })).toEqual({
      name: 'Acme SL',
      taxNumber: 'ESB12345678',
      country: 'ES',
    })
  })

  it.each(['name', 'taxNumber', 'country'] as const)('rejects a block without %s', (field) => {
    for (const value of [undefined, '', '  ']) {
      const result = fiscalDataSchema.safeParse({ ...full, [field]: value })
      expect(result.success).toBe(false)
      expect(result.error?.issues.map((i) => i.path.join('.'))).toContain(field)
    }
  })

  it.each(['501964844', '000000000', '50196484'])('rejects the NIF %s on the tax number field', (taxNumber) => {
    const result = fiscalDataSchema.safeParse({ ...full, taxNumber })
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual(['taxNumber'])
  })

  it.each([
    ['name', 100],
    ['address', 200],
    ['postalCode', 20],
    ['city', 100],
  ] as const)('limits %s to %i characters', (field, max) => {
    expect(fiscalDataSchema.safeParse({ ...full, [field]: 'a'.repeat(max) }).success).toBe(true)
    expect(fiscalDataSchema.safeParse({ ...full, [field]: 'a'.repeat(max + 1) }).success).toBe(false)
  })

  it('limits the typed tax number to 30 characters', () => {
    expect(fiscalDataSchema.safeParse({ ...full, taxNumber: `501964843${'-'.repeat(22)}` }).success).toBe(false)
  })
})
