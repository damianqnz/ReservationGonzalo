/**
 * Settings of the one InvoiceXpress account of the deployment: one row, owned by one owner.
 * The API key lives in the environment; only whether it is set ever leaves this file.
 */
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { isAdmin, type AuthUser } from '@/shared/lib/authz'
import { checkConnection, listSequences, listTaxes } from '@/domains/invoicing/lib/invoicexpress/client'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'
import type { SettingsUpdate } from '@/domains/invoicing/validations/settingsSchema'
import type {
  InvoicingAccountError,
  InvoicingConnectionCheck,
  InvoicingSettingsData,
  InvoicingSettingsSaved,
  InvoicingSettingsView,
} from '@/domains/invoicing/types/dashboard'

export type SettingsRefusal =
  | 'OTHER_OWNER'
  | 'FORBIDDEN_OWNER'
  | 'OWNER_HAS_NO_PROPERTY'
  | 'EXEMPTION_REQUIRED'
  | 'EXEMPTION_NOT_APPLICABLE'
  | 'SERIES_NOT_FOUND'
  | 'VAT_RATE_NOT_FOUND'
  | 'SETTINGS_INCOMPLETE'
  | InvoicingAccountError

type Refused = { ok: false; reason: SettingsRefusal }
const refuse = (reason: SettingsRefusal): Refused => ({ ok: false, reason })

const SELECT = {
  ownerId: true,
  autoIssue: true,
  vatRate: true,
  exemptionCode: true,
  seriesId: true,
  seriesName: true,
  lastConnectionCheckAt: true,
  lastConnectionCheckOk: true,
} as const

const findRow = () => db.invoicingSettings.findUnique({ where: { id: 1 }, select: SELECT })

type Row = NonNullable<Awaited<ReturnType<typeof findRow>>>

const apiKeyConfigured = () => Boolean(process.env.INVOICEXPRESS_API_KEY?.trim())

const belongsToAnother = (row: Row | null, user: AuthUser) => row !== null && !isAdmin(user) && row.ownerId !== user.id

function accountError(error: unknown): InvoicingAccountError {
  if (!(error instanceof InvoiceXpressError)) throw error
  logError('invoicingSettings', error, { kind: error.kind, status: error.status })
  if (error.kind === 'not_configured') return 'NOT_CONFIGURED'
  return error.kind === 'unauthorized' ? 'UNAUTHORIZED' : 'UNREACHABLE'
}

function toData(row: Row, user: AuthUser): InvoicingSettingsData {
  return {
    ...(isAdmin(user) && { ownerId: row.ownerId }),
    autoIssue: row.autoIssue,
    vatRate: row.vatRate === null ? null : Number(row.vatRate),
    exemptionCode: row.exemptionCode,
    seriesId: row.seriesId,
    seriesName: row.seriesName,
    lastConnectionCheckAt: row.lastConnectionCheckAt?.toISOString() ?? null,
    lastConnectionCheckOk: row.lastConnectionCheckOk,
  }
}

async function accountOptions(): Promise<InvoicingSettingsView['options']> {
  const none = { series: [], vatRates: [] }
  if (!apiKeyConfigured()) return { ...none, error: 'NOT_CONFIGURED' }
  try {
    const [sequences, taxes] = await Promise.all([listSequences(), listTaxes()])
    return {
      series: sequences.map(({ id, name, isDefault }) => ({ id: String(id), name, isDefault })),
      vatRates: taxes.map(({ value, name, region }) => ({ value, name, region })),
      error: null,
    }
  } catch (error) {
    return { ...none, error: accountError(error) }
  }
}

/** The stored settings with the series and VAT rates the account offers. */
export async function getInvoicingSettings(
  user: AuthUser,
): Promise<{ ok: true; view: InvoicingSettingsView } | Refused> {
  const row = await findRow()
  if (belongsToAnother(row, user)) return refuse('OTHER_OWNER')
  return {
    ok: true,
    view: {
      apiKeyConfigured: apiKeyConfigured(),
      settings: row && toData(row, user),
      options: await accountOptions(),
    },
  }
}

/** Creates or edits the row. Only the values given are checked against the account. */
export async function updateInvoicingSettings(
  user: AuthUser,
  input: SettingsUpdate,
): Promise<{ ok: true; view: InvoicingSettingsSaved } | Refused> {
  const row = await findRow()
  if (belongsToAnother(row, user)) return refuse('OTHER_OWNER')
  if (!isAdmin(user) && input.ownerId !== undefined && input.ownerId !== user.id) return refuse('FORBIDDEN_OWNER')

  const ownerId = input.ownerId ?? row?.ownerId ?? user.id
  if (isAdmin(user) && ownerId !== row?.ownerId && (await db.property.count({ where: { ownerId } })) === 0) {
    return refuse('OWNER_HAS_NO_PROPERTY')
  }

  const storedRate = row?.vatRate == null ? null : Number(row.vatRate)
  const vatRate = input.vatRate !== undefined ? input.vatRate : storedRate
  const exemption = input.exemptionCode !== undefined ? input.exemptionCode : (row?.exemptionCode ?? null)
  const exemptionCode = vatRate === 0 ? exemption : null
  const autoIssue = input.autoIssue ?? row?.autoIssue ?? false

  if (input.exemptionCode != null && vatRate !== 0) return refuse('EXEMPTION_NOT_APPLICABLE')
  if (autoIssue && !row?.autoIssue && !apiKeyConfigured()) return refuse('NOT_CONFIGURED')
  if (autoIssue && (vatRate === null || (vatRate === 0 && !exemptionCode))) return refuse('SETTINGS_INCOMPLETE')
  if (vatRate === 0 && !exemptionCode) return refuse('EXEMPTION_REQUIRED')

  let seriesId = row?.seriesId ?? null
  let seriesName = row?.seriesName ?? null
  try {
    if (input.vatRate !== undefined && input.vatRate !== null) {
      const taxes = await listTaxes()
      if (!taxes.some((tax) => tax.value === input.vatRate)) return refuse('VAT_RATE_NOT_FOUND')
    }
    if (input.seriesId === null) {
      seriesId = seriesName = null
    } else if (input.seriesId !== undefined) {
      const series = (await listSequences()).find((sequence) => String(sequence.id) === input.seriesId)
      if (!series) return refuse('SERIES_NOT_FOUND')
      seriesId = input.seriesId
      seriesName = series.name
    }
  } catch (error) {
    return refuse(accountError(error))
  }

  const data = { ownerId, autoIssue, vatRate, exemptionCode, seriesId, seriesName }
  if (!row) {
    try {
      await db.invoicingSettings.create({ data: { id: 1, ...data } })
    } catch (error) {
      // P2002: the one row was created meanwhile
      if (error instanceof Error && 'code' in error && error.code === 'P2002') return refuse('OTHER_OWNER')
      throw error
    }
  } else {
    const { count } = await db.invoicingSettings.updateMany({ where: { id: 1, ownerId: row.ownerId }, data })
    if (count === 0) return refuse('OTHER_OWNER')
  }

  const saved = await findRow()
  return { ok: true, view: { apiKeyConfigured: apiKeyConfigured(), settings: saved && toData(saved, user) } }
}

/** A read-only call to InvoiceXpress. The result is kept on the settings row, when there is one. */
export async function checkInvoicingConnection(
  user: AuthUser,
): Promise<{ ok: true; check: InvoicingConnectionCheck } | Refused> {
  const row = await findRow()
  if (belongsToAnother(row, user)) return refuse('OTHER_OWNER')

  let reason: InvoicingAccountError | null = null
  try {
    await checkConnection()
  } catch (error) {
    reason = accountError(error)
  }
  const checkedAt = new Date()
  if (row) {
    await db.invoicingSettings.updateMany({
      where: { id: 1, ownerId: row.ownerId },
      data: { lastConnectionCheckAt: checkedAt, lastConnectionCheckOk: reason === null },
    })
  }
  return { ok: true, check: { connected: reason === null, reason, checkedAt: checkedAt.toISOString() } }
}
