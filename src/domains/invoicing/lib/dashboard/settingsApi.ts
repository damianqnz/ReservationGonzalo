import type {
  InvoicingConnectionCheck,
  InvoicingSettingsSaved,
  InvoicingSettingsView,
} from '@/domains/invoicing/types/dashboard'
import type { SettingsUpdate } from '@/domains/invoicing/validations/settingsSchema'

const REFUSALS: ReadonlySet<string> = new Set([
  'OTHER_OWNER',
  'SETTINGS_CHANGED',
  'SETTINGS_INCOMPLETE',
  'NOT_CONFIGURED',
  'UNAUTHORIZED',
  'UNREACHABLE',
  'VAT_RATE_NOT_FOUND',
  'SERIES_NOT_FOUND',
  'EXEMPTION_REQUIRED',
  'EXEMPTION_NOT_APPLICABLE',
  'OWNER_HAS_NO_PROPERTY',
  'FORBIDDEN_OWNER',
])

/** Message key, relative to `Dashboard.invoicing`, of an answer that was not a success. */
export function refusalKey(status: number, code: string | undefined): string {
  if (status === 429) return 'settings.refusals.RATE_LIMIT'
  if (code && REFUSALS.has(code)) return `settings.refusals.${code}`
  if (status === 401) return 'feedback.unauthorized'
  if (status === 403) return 'feedback.forbidden'
  return status === 400 ? 'settings.refusals.invalid' : 'feedback.server'
}

export type SettingsResult<T> = { ok: true; data: T } | { ok: false; messageKey: string; code?: string }

async function call<T>(url: string, init: RequestInit | undefined, send: typeof fetch): Promise<SettingsResult<T>> {
  try {
    const response = await send(url, init)
    const body = (await response.json().catch(() => null)) as { data?: T; code?: string } | null
    if (response.ok && body?.data) return { ok: true, data: body.data }
    return { ok: false, messageKey: refusalKey(response.status, body?.code), code: body?.code }
  } catch {
    return { ok: false, messageKey: 'settings.refusals.network' }
  }
}

const URL_SETTINGS = '/api/settings/invoicing'

export const fetchSettingsOptions = (send: typeof fetch = fetch) =>
  call<InvoicingSettingsView>(URL_SETTINGS, undefined, send)

export const saveSettings = (patch: SettingsUpdate, send: typeof fetch = fetch) =>
  call<InvoicingSettingsSaved>(
    URL_SETTINGS,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) },
    send,
  )

export const testConnection = (send: typeof fetch = fetch) =>
  call<InvoicingConnectionCheck>(`${URL_SETTINGS}/connection`, { method: 'POST' }, send)
