import type { NextRequest } from 'next/server'
import { listInvoices } from '@/domains/invoicing/services/invoiceQueryService'
import { invoiceListFiltersSchema } from '@/domains/invoicing/validations/dashboardSchema'
import { invalid, ok } from '@/shared/lib/apiResponse'
import { requireRole } from '@/shared/lib/authz'
import { pageOf, serverError } from './_lib/http'

// ─── GET /api/dashboard/invoices ─────────────────────────────────────────────

export async function GET(req: NextRequest) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const filters = invoiceListFiltersSchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
    if (!filters.success) return invalid(filters.error)

    return ok(await listInvoices(guard.user, filters.data, pageOf(req)))
  } catch (error) {
    return serverError('dashboard/invoices/GET', error)
  }
}
