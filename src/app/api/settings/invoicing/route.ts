// InvoiceXpress answers in up to 15 s per call: up to 10 pages of series, then or beside the rates
export const maxDuration = 180

import type { NextRequest } from 'next/server'
import {
  getInvoicingSettings,
  updateInvoicingSettings,
  type SettingsRefusal,
} from '@/domains/invoicing/services/invoicingSettingsService'
import { settingsUpdateSchema } from '@/domains/invoicing/validations/settingsSchema'
import { fail, invalid, ok } from '@/shared/lib/apiResponse'
import { requireRole } from '@/shared/lib/authz'
import { logError } from '@/shared/lib/logger'

const REFUSALS: Record<SettingsRefusal, [number, string]> = {
  OTHER_OWNER: [409, 'Invoicing is already set up by another owner.'],
  FORBIDDEN_OWNER: [403, 'Forbidden.'],
  OWNER_HAS_NO_PROPERTY: [400, 'The owner must own at least one property.'],
  EXEMPTION_REQUIRED: [400, 'A VAT rate of 0 needs an exemption code.'],
  EXEMPTION_NOT_APPLICABLE: [400, 'An exemption code only applies to a VAT rate of 0.'],
  SERIES_NOT_FOUND: [400, 'The series does not exist in the InvoiceXpress account.'],
  VAT_RATE_NOT_FOUND: [400, 'The VAT rate does not exist in the InvoiceXpress account.'],
  SETTINGS_INCOMPLETE: [409, 'Set the VAT rate, and the exemption code when the rate is 0, to issue automatically.'],
  SETTINGS_CHANGED: [409, 'The settings changed meanwhile. Reload them and try again.'],
  NOT_CONFIGURED: [409, 'The InvoiceXpress API key is not configured.'],
  UNAUTHORIZED: [502, 'InvoiceXpress refused the API key.'],
  UNREACHABLE: [502, 'InvoiceXpress could not be reached.'],
}

function refused(reason: SettingsRefusal) {
  const [status, message] = REFUSALS[reason]
  return fail(message, status, { code: reason })
}

function serverError(scope: string, error: unknown) {
  logError(scope, error)
  return fail('An unexpected error occurred.', 500)
}

// ─── GET /api/settings/invoicing ─────────────────────────────────────────────

export async function GET() {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    const result = await getInvoicingSettings(guard.user)
    return result.ok ? ok(result.view) : refused(result.reason)
  } catch (error) {
    return serverError('settings/invoicing/GET', error)
  }
}

// ─── PATCH /api/settings/invoicing ───────────────────────────────────────────

export async function PATCH(req: NextRequest) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response

    let body: unknown
    try {
      body = await req.json()
    } catch {
      return fail('Invalid JSON.', 400)
    }
    const parsed = settingsUpdateSchema.safeParse(body)
    if (!parsed.success) return invalid(parsed.error)

    const result = await updateInvoicingSettings(guard.user, parsed.data)
    return result.ok ? ok(result.view) : refused(result.reason)
  } catch (error) {
    return serverError('settings/invoicing/PATCH', error)
  }
}
