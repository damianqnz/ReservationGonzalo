export const maxDuration = 90

import { after, type NextRequest } from 'next/server'
import {
  processInvoiceDeliveries,
  requestInvoiceDelivery,
} from '@/domains/invoicing/services/invoiceDeliveryService'
import { fail, ok } from '@/shared/lib/apiResponse'
import { logError } from '@/shared/lib/logger'
import { requireInvoice, serverError, type InvoiceContext } from '../../_lib/http'

// No send starts that could outlive this (the longest takes 55 s); 10 s of the function are left over
const AFTER_RUN_BUDGET_MS = (maxDuration - 10) * 1000

// ─── POST /api/dashboard/invoices/[id]/resend ────────────────────────────────
// Sends the invoice to the guest again. The send runs after the response; the cron takes the rest.

export async function POST(_req: NextRequest, context: InvoiceContext) {
  try {
    const guard = await requireInvoice(context)
    if (!guard.ok) return guard.response
    const { id, bookingId } = guard.invoice

    if (!(await requestInvoiceDelivery(id))) {
      return fail('This invoice cannot be sent in its current state.', 409, { code: 'NOT_RESENDABLE' })
    }
    after(async () => {
      const filter = { bookingIds: [bookingId], deadline: Date.now() + AFTER_RUN_BUDGET_MS }
      await processInvoiceDeliveries(filter).catch((error: unknown) =>
        logError('invoice resend', error, { invoiceId: id }),
      )
    })
    return ok({ queued: true }, 202)
  } catch (error) {
    return serverError('dashboard/invoices/[id]/resend/POST', error)
  }
}
