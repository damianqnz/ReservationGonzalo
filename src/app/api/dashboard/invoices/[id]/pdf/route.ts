export const maxDuration = 60

import { NextResponse, type NextRequest } from 'next/server'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'
import { getInvoicePdf } from '@/domains/invoicing/services/invoiceDeliveryService'
import { pdfQuerySchema } from '@/domains/invoicing/validations/dashboardSchema'
import { fail, invalid } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { requireInvoice, serverError, type InvoiceContext } from '../../_lib/http'

// ─── GET /api/dashboard/invoices/[id]/pdf?download=1 ─────────────────────────
// The bytes are streamed from here: the provider's link never reaches the browser.

// A browser following a link is sent to a page that explains the failure, never shown JSON
async function failurePage(req: NextRequest, context: InvoiceContext, reason: string): Promise<NextResponse | null> {
  if (!req.headers.get('accept')?.includes('text/html')) return null
  const id = encodeURIComponent((await context.params).id)
  const location = reason === 'signin' ? '/login' : `/dashboard/facturacion/${id}${reason && `?pdf=${reason}`}`
  return new NextResponse(null, { status: 303, headers: { Location: location, 'Cache-Control': 'private, no-store' } })
}

export async function GET(req: NextRequest, context: InvoiceContext) {
  try {
    const guard = await requireInvoice(context)
    // The invoice page answers for a missing or foreign one itself
    if (!guard.ok) {
      const reason = guard.response.status === 401 ? 'signin' : ''
      return (await failurePage(req, context, reason)) ?? guard.response
    }

    const query = pdfQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
    if (!query.success) return invalid(query.error)

    const pdf = await getInvoicePdf(guard.invoice.id)
    if (pdf.status === 'generating') {
      const page = await failurePage(req, context, 'generating')
      return page ?? fail('The PDF is still being generated. Try again shortly.', 202, { code: 'PDF_GENERATING' })
    }
    if (pdf.status === 'unavailable') {
      const page = await failurePage(req, context, 'unavailable')
      return page ?? fail('This invoice has no PDF.', 409, { code: 'PDF_UNAVAILABLE' })
    }
    const disposition = query.data.download === '1' ? 'attachment' : 'inline'
    return new NextResponse(Buffer.from(pdf.bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="${pdf.fileName}"`,
        'Content-Length': String(pdf.bytes.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    if (error instanceof InvoiceXpressError) {
      logError('dashboard/invoices/[id]/pdf/GET', error, { kind: error.kind, status: error.status })
      const page = await failurePage(req, context, 'provider')
      return page ?? fail('The PDF could not be fetched from InvoiceXpress.', 502, { code: 'PDF_PROVIDER_ERROR' })
    }
    const json = serverError('dashboard/invoices/[id]/pdf/GET', error)
    return (await failurePage(req, context, 'error')) ?? json
  }
}
