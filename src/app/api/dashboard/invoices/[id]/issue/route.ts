export const maxDuration = 150

import { after, type NextRequest } from 'next/server'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'
import { processInvoiceJobs, requestInvoiceIssue } from '@/domains/invoicing/services/invoiceWorker'
import { fail, ok } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { requireInvoice, serverError, type InvoiceContext } from '../../_lib/http'

// One deadline for issuing and then delivery: each longest job fits (60 s, then 55 s)
const AFTER_RUN_BUDGET_MS = 120_000

// ─── POST /api/dashboard/invoices/[id]/issue ─────────────────────────────────
// Issues a waiting invoice or retries one. The job runs after the response; the cron takes the rest.

export async function POST(_req: NextRequest, context: InvoiceContext) {
  try {
    const guard = await requireInvoice(context)
    if (!guard.ok) return guard.response
    const { id, bookingId } = guard.invoice

    if (!(await requestInvoiceIssue(id))) {
      return fail('This invoice cannot be issued in its current state.', 409, { code: 'NOT_ISSUABLE' })
    }
    after(async () => {
      const filter = { bookingIds: [bookingId], deadline: Date.now() + AFTER_RUN_BUDGET_MS }
      await processInvoiceJobs(filter).catch((error: unknown) => logError('invoice issue', error, { invoiceId: id }))
      await processInvoiceDeliveries(filter).catch((error: unknown) =>
        logError('invoice issue email', error, { invoiceId: id }),
      )
    })
    return ok({ queued: true }, 202)
  } catch (error) {
    return serverError('dashboard/invoices/[id]/issue/POST', error)
  }
}
