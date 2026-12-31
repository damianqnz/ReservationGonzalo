import type { InvoiceAction } from '@/domains/invoicing/lib/dashboard/invoiceView'

const FAILURES: Partial<Record<number, string>> = {
  401: 'feedback.unauthorized',
  403: 'feedback.forbidden',
  404: 'feedback.notFound',
  409: 'feedback.conflict',
}

/** Asks the API to issue (also to retry) or resend. `messageKey` is what to tell the host. */
export async function requestInvoiceAction(
  action: InvoiceAction,
  id: string,
  send: typeof fetch = fetch,
): Promise<{ ok: boolean; messageKey: string }> {
  const route = action === 'resend' ? 'resend' : 'issue'
  try {
    const response = await send(`/api/dashboard/invoices/${encodeURIComponent(id)}/${route}`, { method: 'POST' })
    if (!response.ok) return { ok: false, messageKey: FAILURES[response.status] ?? 'feedback.server' }
    return { ok: true, messageKey: `feedback.${route}Queued` }
  } catch {
    return { ok: false, messageKey: 'feedback.network' }
  }
}
