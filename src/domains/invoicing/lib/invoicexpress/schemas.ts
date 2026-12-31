import { z } from 'zod'

export type InvoiceXpressDocumentStatus = 'draft' | 'finalized' | 'canceled' | 'deleted'

export type InvoiceXpressPdf = { status: 'ready'; url: string } | { status: 'generating' }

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
  /** Tax number of the client on the document; null when the answer does not carry one. */
  clientTaxNumber: string | null
  /** Provider class name, e.g. `InvoiceReceipt`; null when the answer does not carry one. */
  documentType: string | null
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

// An unexpected shape must not make the document unreadable: every retry would fail the same way
const taxNumber = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : null)

const totalsSchema = z.object({ total: centsSchema, before_taxes: centsSchema, taxes: centsSchema })

const rawDocumentSchema = z.looseObject({
  id: idSchema,
  status: statusSchema,
  date: dateSchema,
  sequence_number: z.string().nullish(),
  sequence_id: idSchema.nullish(),
  atcud: z.string().nullish(),
  permalink: z.string().nullish(),
  type: z.unknown().optional(),
  fiscal_id: z.unknown().optional(),
  client: z.object({ fiscal_id: z.unknown().optional() }).nullish(),
})

const documentSchema = rawDocumentSchema.transform((raw, context): InvoiceXpressDocument => {
  // Totals live under `summary`, except in the change-state answer where they sit at the root
  const totals = totalsSchema.safeParse(raw.summary ?? raw)
  if (!totals.success) {
    const prefix = raw.summary ? ['summary'] : []
    for (const issue of totals.error.issues) {
      context.addIssue({ code: 'custom', path: [...prefix, ...issue.path], message: 'Invalid total' })
    }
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
    clientTaxNumber: taxNumber(raw.client?.fiscal_id) || taxNumber(raw.fiscal_id) || null,
    // Anything present is kept, so that a type we do not know is never taken for no type
    documentType: raw.type == null || raw.type === '' ? null : String(raw.type),
  }
})

const wrapperSchema = z.looseObject({ invoice: z.unknown() })

// Some answers use `invoice` as the wrapper; one key keeps the failing field paths readable
export const documentResponseSchema = z.preprocess(
  (body) => {
    const wrapper = wrapperSchema.safeParse(body).data
    return wrapper?.invoice ? { invoice_receipt: wrapper.invoice } : body
  },
  z.object({ invoice_receipt: documentSchema }).transform((body) => body.invoice_receipt),
)

export const pdfResponseSchema = z
  .object({ pdf: z.object({ url: z.string().min(1) }) })
  .transform(({ pdf }): InvoiceXpressPdf => ({ status: 'ready', url: pdf.url }))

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
