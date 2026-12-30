export const ACCESS_HOURS_MIN = 1
export const ACCESS_HOURS_MAX = 168

export interface AccessData {
  accessCode: string | null
  wifiName: string | null
  wifiPassword: string | null
  floor: string | null
  accessInstructions: string | null
  contactPhone: string | null
}

export type MissingAccess = 'entry' | 'wifiName'

const has = (value: string | null | undefined) => Boolean(value?.trim())

/**
 * What stops the access details from being sent: no way in (neither a door code nor arrival
 * instructions), or a wifi password with no network name. Everything else is optional.
 */
export function missingAccessData(data: Partial<AccessData>): MissingAccess[] {
  const missing: MissingAccess[] = []
  if (!has(data.accessCode) && !has(data.accessInstructions)) missing.push('entry')
  if (has(data.wifiPassword) && !has(data.wifiName)) missing.push('wifiName')
  return missing
}
