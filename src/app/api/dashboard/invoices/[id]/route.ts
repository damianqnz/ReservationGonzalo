import type { NextRequest } from 'next/server'
import { getInvoice } from '@/domains/invoicing/services/invoiceQueryService'
import { ok } from '@/shared/lib/apiResponse'
import { requireRole } from '@/shared/lib/authz'
import { invoiceIdOf, invoiceNotFound, pageOf, serverError, type InvoiceContext } from '../_lib/http'

// ─── GET /api/dashboard/invoices/[id] ────────────────────────────────────────
// `page` and `pageSize` page the attempt log.

export async function GET(req: NextRequest, context: InvoiceContext) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const id = await invoiceIdOf(context)
    const invoice = id ? await getInvoice(guard.user, id, pageOf(req)) : null
    return invoice ? ok(invoice) : invoiceNotFound()
  } catch (error) {
    return serverError('dashboard/invoices/[id]/GET', error)
  }
}
