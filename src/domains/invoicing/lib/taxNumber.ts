import type { TaxNumberResult } from '@/domains/invoicing/types'

const FOREIGN_MIN_LENGTH = 5
const FOREIGN_MAX_LENGTH = 20

/** Uppercases a tax number and drops the separators people type in it. */
export function normalizeTaxNumber(raw: string): string {
  return raw.replace(/[\s.-]/g, '').toUpperCase()
}

/** A Portuguese NIF has 9 digits, never starting with 0, the last one a mod 11 check digit. */
function hasValidNifCheckDigit(nif: string): boolean {
  const sum = [...nif.slice(0, 8)].reduce((acc, digit, i) => acc + Number(digit) * (9 - i), 0)
  const remainder = 11 - (sum % 11)
  return Number(nif[8]) === (remainder >= 10 ? 0 : remainder)
}

/**
 * Normalizes and validates a tax number. Portuguese ones (country `PT` or a `PT` prefix) are
 * returned without the prefix and need a valid check digit; foreign ones are only checked
 * by length and characters. Safe to use in client and server Zod schemas.
 * @param country ISO 3166-1 alpha-2 code of the fiscal address
 */
export function parseTaxNumber(raw: string, country: string): TaxNumberResult {
  const normalized = normalizeTaxNumber(raw)
  const hasPtPrefix = normalized.startsWith('PT')
  const isPortuguese = hasPtPrefix || country.toUpperCase() === 'PT'
  const value = hasPtPrefix ? normalized.slice(2) : normalized

  if (!value) return { ok: false, reason: 'EMPTY' }

  if (isPortuguese) {
    if (!/^[1-9]\d*$/.test(value)) return { ok: false, reason: 'INVALID_CHARACTERS' }
    if (value.length !== 9) return { ok: false, reason: 'INVALID_LENGTH' }
    if (!hasValidNifCheckDigit(value)) return { ok: false, reason: 'INVALID_CHECK_DIGIT' }
    return { ok: true, value }
  }

  if (!/^[A-Z0-9]+$/.test(value)) return { ok: false, reason: 'INVALID_CHARACTERS' }
  if (value.length < FOREIGN_MIN_LENGTH || value.length > FOREIGN_MAX_LENGTH) {
    return { ok: false, reason: 'INVALID_LENGTH' }
  }
  return { ok: true, value }
}
