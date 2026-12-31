// One InvoiceXpress call of up to 15 s
export const maxDuration = 30

import { checkInvoicingConnection } from '@/domains/invoicing/services/invoicingSettingsService'
import { fail, ok } from '@/shared/lib/apiResponse'
import { requireRole } from '@/shared/lib/authz'
import { logError } from '@/shared/lib/logger'
import { checkRateLimit } from '@/shared/lib/rateLimiter'

// ─── POST /api/settings/invoicing/connection ─────────────────────────────────

export async function POST() {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    if (!(await checkRateLimit(`invoicing-check:${guard.user.id}`, 5, 10 * 60 * 1000))) {
      return fail('Too many requests.', 429)
    }
    const result = await checkInvoicingConnection(guard.user)
    if (!result.ok) return fail('Invoicing is already set up by another owner.', 409, { code: result.reason })
    return ok(result.check)
  } catch (error) {
    logError('settings/invoicing/connection/POST', error)
    return fail('An unexpected error occurred.', 500)
  }
}
