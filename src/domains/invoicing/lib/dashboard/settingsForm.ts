import type { InvoicingSettingsData, InvoicingSettingsView } from '@/domains/invoicing/types/dashboard'
import type { SettingsUpdate } from '@/domains/invoicing/validations/settingsSchema'

/** The fields as the inputs hold them; '' is "not chosen". */
export interface SettingsDraft {
  autoIssue: boolean
  vatRate: string
  exemptionCode: string
  seriesId: string
  /** ADMIN, only while there are no settings */
  ownerId: string
}

export const toDraft = (settings: InvoicingSettingsData | null): SettingsDraft => ({
  autoIssue: settings?.autoIssue ?? false,
  vatRate: settings?.vatRate == null ? '' : String(settings.vatRate),
  exemptionCode: settings?.exemptionCode ?? '',
  seriesId: settings?.seriesId ?? '',
  ownerId: '',
})

export const needsExemption = ({ vatRate }: SettingsDraft): boolean => vatRate !== '' && Number(vatRate) === 0
export const isExemptionCode = (value: string): boolean => /^M\d{2}$/.test(value)

export type Missing = 'apiKey' | 'vatRate' | 'exemptionCode' | 'owner'

export function missingForAutoIssue(
  draft: SettingsDraft,
  { apiKeyConfigured, needsOwner }: { apiKeyConfigured: boolean; needsOwner: boolean },
): Missing[] {
  const missing: Record<Missing, boolean> = {
    apiKey: !apiKeyConfigured,
    vatRate: draft.vatRate === '',
    exemptionCode: needsExemption(draft) && !isExemptionCode(draft.exemptionCode),
    owner: needsOwner && !draft.ownerId,
  }
  return (Object.keys(missing) as Missing[]).filter((key) => missing[key])
}

/** The PATCH body: what changed, or everything when the settings are being created. Empty: nothing to save. */
export function buildPatch(saved: InvoicingSettingsData | null, draft: SettingsDraft): SettingsUpdate {
  const before = toDraft(saved)
  const changed = (key: keyof SettingsDraft) => draft[key] !== before[key]
  const rateChanged = changed('vatRate')
  const exemptionChanged = needsExemption(draft) && (rateChanged || changed('exemptionCode'))
  const ownerChanged = !saved && changed('ownerId')
  const dirty = changed('autoIssue') || rateChanged || changed('seriesId') || exemptionChanged || ownerChanged
  if (!dirty) return {}
  const send = (key: keyof SettingsDraft) => !saved || changed(key)
  return {
    ...(send('autoIssue') && { autoIssue: draft.autoIssue }),
    ...(send('vatRate') && { vatRate: draft.vatRate === '' ? null : Number(draft.vatRate) }),
    ...(exemptionChanged && { exemptionCode: draft.exemptionCode || null }),
    ...(send('seriesId') && { seriesId: draft.seriesId || null }),
    ...(ownerChanged && { ownerId: draft.ownerId }),
  }
}

/** Reloaded values with the fields the host had edited kept on top. */
export function rebase(before: SettingsDraft, draft: SettingsDraft, fresh: SettingsDraft): SettingsDraft {
  const edited = Object.entries(draft).filter(([key, value]) => before[key as keyof SettingsDraft] !== value)
  return { ...fresh, ...Object.fromEntries(edited) }
}

/** The account lists a rate once per region: the settings only store the number. */
export function vatChoices(rates: InvoicingSettingsView['options']['vatRates']): { value: string; detail: string }[] {
  const byValue = new Map<number, string[]>()
  for (const { value, name, region } of rates) {
    const label = [name, region && `(${region})`].filter(Boolean).join(' ')
    byValue.set(value, [...(byValue.get(value) ?? []), label])
  }
  return [...byValue]
    .sort(([a], [b]) => a - b)
    .map(([value, labels]) => ({ value: String(value), detail: labels.filter(Boolean).join(', ') }))
}
