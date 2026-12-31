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

export async function GET(req: NextRequest, context: InvoiceContext) {
  try {
    const guard = await requireInvoice(context)
    if (!guard.ok) return guard.response

    const query = pdfQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
    if (!query.success) return invalid(query.error)

    const pdf = await getInvoicePdf(guard.invoice.id)
    if (pdf.status === 'generating') {
      return fail('The PDF is still being generated. Try again shortly.', 202, { code: 'PDF_GENERATING' })
    }
    if (pdf.status === 'unavailable') {
      return fail('This invoice has no PDF.', 409, { code: 'PDF_UNAVAILABLE' })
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
      return fail('The PDF could not be fetched from InvoiceXpress.', 502, { code: 'PDF_PROVIDER_ERROR' })
    }
    return serverError('dashboard/invoices/[id]/pdf/GET', error)
  }
}
