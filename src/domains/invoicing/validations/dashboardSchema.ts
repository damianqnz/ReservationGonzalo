import { z } from 'zod'
import { InvoiceStatus } from '@/generated/prisma/client'

/** An empty field of the filter form is no filter. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (typeof value === 'string' ? value.trim() || undefined : value), schema.optional())

/** PostgreSQL text cannot hold a NUL character. */
const text = (max: number) =>
  z.string().max(max).refine((value) => !value.includes('\0'), { message: 'Invalid character.' })

/** Far enough for any invoice, and within what the query can compare. */
const day = z.iso.date().refine((value) => value >= '2000-01-01' && value <= '2999-12-31', {
  message: 'The date is out of range.',
})

export const invoiceListFiltersSchema = z
  .object({
    status: optional(z.enum(InvoiceStatus)),
    /** Europe/Lisbon days, both inclusive */
    from: optional(day),
    to: optional(day),
    customer: optional(text(200)),
    booking: optional(text(50)),
    series: optional(text(50)),
  })
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: '"from" must not be after "to".',
    path: ['from'],
  })

export type InvoiceListFilters = z.infer<typeof invoiceListFiltersSchema>

export const invoiceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/)

export const pdfQuerySchema = z.object({ download: z.enum(['0', '1']).optional() })
