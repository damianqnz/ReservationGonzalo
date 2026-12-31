import { z } from 'zod'

export type InvoiceXpressDocumentStatus = 'draft' | 'finalized' | 'canceled' | 'deleted'

/** One shape for every endpoint that returns a document. */
export interface InvoiceXpressDocument {
  id: number
  status: InvoiceXpressDocumentStatus
  /** YYYY-MM-DD */
  date: string
  totalCents: number
  beforeTaxesCents: number
  taxesCents: number
  sequenceNumber: string | null
  sequenceId: number | null
  atcud: string | null
  permalink: string | null
}

const STATUSES = {
  draft: 'draft',
  final: 'finalized',
  finalized: 'finalized',
  sent: 'finalized',
  settled: 'finalized',
  second_copy: 'finalized',
  canceled: 'canceled',
  deleted: 'deleted',
} as const

const statusSchema = z
  .enum(['draft', 'final', 'finalized', 'sent', 'settled', 'second_copy', 'canceled', 'deleted'])
  .transform((status): InvoiceXpressDocumentStatus => STATUSES[status])

const centsSchema = z
  .union([z.number(), z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number)])
  .transform((euros) => Math.round(euros * 100))
  .pipe(z.number().int())

// The change-state endpoint answers dd/mm/yyyy, the others YYYY-MM-DD
const dateSchema = z
  .string()
  .transform((value) => value.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1'))
  .pipe(z.iso.date())

const idSchema = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().positive())

const totalsSchema = z.object({ total: centsSchema, before_taxes: centsSchema, taxes: centsSchema })

const rawDocumentSchema = z.looseObject({
  id: idSchema,
  status: statusSchema,
  date: dateSchema,
  sequence_number: z.string().nullish(),
  sequence_id: idSchema.nullish(),
  atcud: z.string().nullish(),
  permalink: z.string().nullish(),
})

const documentSchema = rawDocumentSchema.transform((raw, context): InvoiceXpressDocument => {
  // Totals live under `summary`, except in the change-state answer where they sit at the root
  const totals = totalsSchema.safeParse(raw.summary ?? raw)
  if (!totals.success) {
    context.addIssue({ code: 'custom', message: 'Missing document totals' })
    return z.NEVER
  }
  return {
    id: raw.id,
    status: raw.status,
    date: raw.date,
    totalCents: totals.data.total,
    beforeTaxesCents: totals.data.before_taxes,
    taxesCents: totals.data.taxes,
    sequenceNumber: raw.sequence_number || null,
    sequenceId: raw.sequence_id ?? null,
    // "N/D" is the placeholder of a document with no ATCUD
    atcud: raw.atcud && raw.atcud !== 'N/D' ? raw.atcud : null,
    permalink: raw.permalink || null,
  }
})

export const documentResponseSchema = z.union([
  z.object({ invoice_receipt: documentSchema }).transform((body) => body.invoice_receipt),
  z.object({ invoice: documentSchema }).transform((body) => body.invoice),
])

export const pdfResponseSchema = z.object({
  pdf: z.object({ url: z.string().optional(), message: z.string().optional() }),
})

export const taxesResponseSchema = z.object({
  taxes: z.array(
    z.object({
      id: idSchema,
      name: z.string().nullish(),
      value: z.number(),
      code: z.string().nullish(),
      region: z.string().nullish(),
      default_tax: z.number().nullish(),
    }),
  ),
})

export const sequencesResponseSchema = z.object({
  sequences: z.array(z.object({ id: idSchema, serie_name: z.string(), is_default: z.boolean().nullish() })),
  totals: z.object({ pages: z.number().int().nonnegative() }),
})

export const accountResponseSchema = z.object({
  account: z.object({ organization_name: z.string().nullish() }),
})
