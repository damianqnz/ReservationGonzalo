import { z } from 'zod'
import { parseTaxNumber } from '@/domains/invoicing/lib/taxNumber'

// InvoiceXpress rejects a client name over 100; the other limits stay under its documented 255.
export const FISCAL_MAX_LENGTH = { name: 100, taxNumber: 30, address: 200, postalCode: 20, city: 100 } as const

const DEFAULT_MESSAGES = {
  name: 'Fiscal name is required',
  taxNumber: 'Invalid tax number',
  country: 'Fiscal country is required',
  tooLong: 'Fiscal field is too long',
}

/** The fiscal block of a booking: trimmed, limited, tax number normalized. Shared by the form and the API. */
export function buildFiscalDataSchema(messages = DEFAULT_MESSAGES) {
  const text = (error: string, max: number) =>
    z.string({ error }).trim().max(max, messages.tooLong)
  const optional = (max: number) =>
    text(messages.tooLong, max)
      .transform((value) => value || undefined)
      .optional()

  return z
    .object({
      name: text(messages.name, FISCAL_MAX_LENGTH.name).min(2, messages.name),
      taxNumber: text(messages.taxNumber, FISCAL_MAX_LENGTH.taxNumber).min(1, messages.taxNumber),
      address: optional(FISCAL_MAX_LENGTH.address),
      postalCode: optional(FISCAL_MAX_LENGTH.postalCode),
      city: optional(FISCAL_MAX_LENGTH.city),
      country: z
        .string({ error: messages.country })
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{2}$/, messages.country),
    })
    .transform((data, ctx) => {
      const taxNumber = parseTaxNumber(data.taxNumber, data.country)
      if (!taxNumber.ok) {
        ctx.addIssue({ code: 'custom', path: ['taxNumber'], message: messages.taxNumber })
        return z.NEVER
      }
      return { ...data, taxNumber: taxNumber.value }
    })
}

export const fiscalDataSchema = buildFiscalDataSchema()

export type FiscalData = z.output<typeof fiscalDataSchema>
