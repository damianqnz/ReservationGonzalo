import { z } from 'zod'
import { InvoiceStatus } from '@/generated/prisma/client'

/** An empty field of the filter form is no filter. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === 'string' ? value.trim() || undefined : value), schema.optional())

export const invoiceListFiltersSchema = z
  .object({
    status: optional(z.enum(InvoiceStatus)),
    /** Europe/Lisbon days, both inclusive */
    from: optional(z.iso.date()),
    to: optional(z.iso.date()),
    customer: optional(z.string().max(200)),
    booking: optional(z.string().max(50)),
    series: optional(z.string().max(50)),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: '"from" must not be after "to".',
    path: ['from'],
  })

export type InvoiceListFilters = z.infer<typeof invoiceListFiltersSchema>

export const invoiceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/)

export const pdfQuerySchema = z.object({ download: z.enum(['0', '1']).optional() })
