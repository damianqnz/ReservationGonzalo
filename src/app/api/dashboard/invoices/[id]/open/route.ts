import { NextResponse, type NextRequest } from 'next/server'
import { getInvoiceDocumentLink } from '@/domains/invoicing/services/invoiceQueryService'
import { fail } from '@/shared/lib/apiResponse'
import { requireRole } from '@/shared/lib/authz'
import { invoiceIdOf, invoiceNotFound, serverError, type InvoiceContext } from '../../_lib/http'

// ─── GET /api/dashboard/invoices/[id]/open ───────────────────────────────────
// Redirects to the document in InvoiceXpress. The link may carry a public token: never log it.

export async function GET(_req: NextRequest, context: InvoiceContext) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const id = await invoiceIdOf(context)
    const link = id ? await getInvoiceDocumentLink(guard.user, id) : null
    if (!link) return invoiceNotFound()
    if (!link.url) {
      return fail('This invoice has no InvoiceXpress link.', 409, { code: 'DOCUMENT_LINK_UNAVAILABLE' })
    }
    const response = NextResponse.redirect(link.url, 302)
    response.headers.set('Cache-Control', 'private, no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  } catch (error) {
    return serverError('dashboard/invoices/[id]/open/GET', error)
  }
}
