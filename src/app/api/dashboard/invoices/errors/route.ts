import type { NextRequest } from 'next/server'
import { listInvoiceErrors } from '@/domains/invoicing/services/invoiceQueryService'
import { ok } from '@/shared/lib/apiResponse'
import { requireRole } from '@/shared/lib/authz'
import { pageOf, serverError } from '../_lib/http'

// ─── GET /api/dashboard/invoices/errors ──────────────────────────────────────

export async function GET(req: NextRequest) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    return ok(await listInvoiceErrors(guard.user, pageOf(req)))
  } catch (error) {
    return serverError('dashboard/invoices/errors/GET', error)
  }
}
