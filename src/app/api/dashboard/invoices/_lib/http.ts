import type { NextRequest } from 'next/server'
import { parsePagination, type PageParams } from '@/app/api/dashboard/_lib/pagination'
import { findInvoice } from '@/domains/invoicing/services/invoiceQueryService'
import { invoiceIdSchema } from '@/domains/invoicing/validations/dashboardSchema'
import { fail } from '@/shared/lib/apiResponse'
import { requireRole, type AuthUser, type Guard } from '@/shared/lib/authz'
import { logError } from '@/shared/lib/logger'

export type InvoiceContext = { params: Promise<{ id: string }> }

/** The same answer for a missing invoice, someone else's and a malformed id. */
export const invoiceNotFound = () => fail('Invoice not found.', 404)

export function serverError(scope: string, error: unknown) {
  logError(scope, error)
  return fail('An unexpected error occurred.', 500)
}

export function pageOf(req: NextRequest): PageParams {
  const { searchParams } = new URL(req.url)
  return parsePagination({ page: searchParams.get('page'), pageSize: searchParams.get('pageSize') })
}

export async function invoiceIdOf(context: InvoiceContext): Promise<string | null> {
  return invoiceIdSchema.safeParse((await context.params).id).data ?? null
}

type Invoice = NonNullable<Awaited<ReturnType<typeof findInvoice>>>

/** Session, role and ownership of the invoice named in the path. */
export async function requireInvoice(context: InvoiceContext): Promise<Guard<{ user: AuthUser; invoice: Invoice }>> {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard
  const id = await invoiceIdOf(context)
  const invoice = id ? await findInvoice(guard.user, id) : null
  return invoice ? { ok: true, user: guard.user, invoice } : { ok: false, response: invoiceNotFound() }
}
