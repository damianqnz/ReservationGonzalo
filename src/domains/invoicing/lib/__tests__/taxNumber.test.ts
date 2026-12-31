import { normalizeTaxNumber, parseTaxNumber } from '@/domains/invoicing/lib/taxNumber'

describe('normalizeTaxNumber', () => {
  it('removes spaces, dots and hyphens and uppercases', () => {
    expect(normalizeTaxNumber(' es b-12.345 678 ')).toBe('ESB12345678')
  })
})

describe('parseTaxNumber', () => {
  it.each(['501964843', '999999990', '123456789', '100000010'])('accepts the NIF %s', (nif) => {
    expect(parseTaxNumber(nif, 'PT')).toEqual({ ok: true, value: nif })
  })

  it.each(['501 964 843', 'PT501964843', 'pt 501 964 843', ' PT-501964843 '])(
    'normalizes %p',
    (raw) => {
      expect(parseTaxNumber(raw, 'PT')).toEqual({ ok: true, value: '501964843' })
    },
  )

  it('checks the digit of a PT-prefixed number whatever the country', () => {
    expect(parseTaxNumber('PT501964843', 'FR')).toEqual({ ok: true, value: '501964843' })
    expect(parseTaxNumber('PT501964844', 'FR')).toEqual({ ok: false, reason: 'INVALID_CHECK_DIGIT' })
  })

  it.each([
    ['501964844', 'INVALID_CHECK_DIGIT'],
    ['123456780', 'INVALID_CHECK_DIGIT'],
    ['50196484', 'INVALID_LENGTH'],
    ['5019648430', 'INVALID_LENGTH'],
    ['50196484A', 'INVALID_CHARACTERS'],
    ['PT', 'EMPTY'],
    ['   ', 'EMPTY'],
  ])('rejects the NIF %p with %s', (raw, reason) => {
    expect(parseTaxNumber(raw, 'PT')).toEqual({ ok: false, reason })
  })

  it.each(['000000000', '012345674', 'PT 000 000 000'])('rejects %p: no NIF starts with 0', (raw) => {
    expect(parseTaxNumber(raw, 'PT')).toEqual({ ok: false, reason: 'INVALID_CHARACTERS' })
  })

  it('reads the country case-insensitively', () => {
    expect(parseTaxNumber('501964844', 'pt')).toEqual({ ok: false, reason: 'INVALID_CHECK_DIGIT' })
  })

  it.each([
    ['ES', 'ESB12345678', 'ESB12345678'],
    ['GB', 'gb 123 4567 89', 'GB123456789'],
    ['BR', '123.456.789-00', '12345678900'],
    ['FR', '501964844', '501964844'],
    ['US', '12345', '12345'],
    ['DE', 'A'.repeat(20), 'A'.repeat(20)],
  ])('accepts the %s number %p without a check digit', (country, raw, value) => {
    expect(parseTaxNumber(raw, country)).toEqual({ ok: true, value })
  })

  it.each([
    ['1234', 'INVALID_LENGTH'],
    ['A'.repeat(21), 'INVALID_LENGTH'],
    ['B123_4567', 'INVALID_CHARACTERS'],
    ['<script>', 'INVALID_CHARACTERS'],
    ['', 'EMPTY'],
  ])('rejects the foreign number %p with %s', (raw, reason) => {
    expect(parseTaxNumber(raw, 'ES')).toEqual({ ok: false, reason })
  })
})
