// Calendar block reasons are stored as language-neutral codes so the dashboard can
// translate them. The `reason` column is a single string, so a free-text note is kept
// next to the "other" code as `other:<note>`.

export const BLOCK_REASON_CODES = ['owner_use', 'maintenance', 'external', 'other'] as const

export type BlockReasonCode = (typeof BLOCK_REASON_CODES)[number]

/** Max length of the stored reason (matches the API validation). */
export const BLOCK_REASON_MAX_LENGTH = 200

// Reasons written before codes existed (the dashboard stored Portuguese labels).
const LEGACY_REASONS: Record<string, BlockReasonCode> = {
  'Uso pessoal': 'owner_use',
  'Manutenção': 'maintenance',
  'Reserva externa (Airbnb/Booking)': 'external',
  'Outro': 'other',
}

const NOTE_SEPARATOR = ':'

function isCode(value: string): value is BlockReasonCode {
  return (BLOCK_REASON_CODES as readonly string[]).includes(value)
}

/** Build the stored value for a code; only "other" carries a note. */
export function encodeBlockReason(code: BlockReasonCode, note?: string): string {
  const trimmed = note?.trim()
  if (code !== 'other' || !trimmed) return code
  return `${code}${NOTE_SEPARATOR}${trimmed}`.slice(0, BLOCK_REASON_MAX_LENGTH)
}

/** True for a value the API may store: a code, or `other:<note>`. */
export function isValidStoredBlockReason(value: string): boolean {
  if (isCode(value)) return true
  return value.startsWith(`other${NOTE_SEPARATOR}`) && value.length > 'other'.length + 1
}

// One row exists per night, so an imported block lists every calendar that reports it,
// plus the host's own block of that night when there is one: "Sync: Airbnb + Booking\nmaintenance".
export const SYNC_PREFIX = 'Sync: '
const OWNER_SEPARATOR = ' + '
// A calendar name never contains a line break (see syncOwner)
const HOST_SEPARATOR = '\n'

export interface SyncClaims {
  owners: string[]
  /** Reason of the host's manual block ('' when none was given); null without one */
  host: string | null
}

export function syncOwner(source: string): string {
  return source.replaceAll(OWNER_SEPARATOR, ' & ').replace(/[\r\n]+/g, ' ')
}

export function parseSyncReason(stored: string): SyncClaims {
  const [list, ...rest] = stored.slice(SYNC_PREFIX.length).split(HOST_SEPARATOR)
  return { owners: list.split(OWNER_SEPARATOR), host: rest.length ? rest.join(HOST_SEPARATOR) : null }
}

export function encodeSyncReason({ owners, host }: SyncClaims): string {
  const list = SYNC_PREFIX + owners.join(OWNER_SEPARATOR)
  return host === null ? list : list + HOST_SEPARATOR + host
}

export interface ParsedBlockReason {
  code: BlockReasonCode | null
  note: string | null
}

/**
 * Read a stored reason: new codes, legacy Portuguese labels, legacy free text (→ other)
 * and system markers such as "Sync: Airbnb" (kept verbatim as a note, no code).
 */
export function parseBlockReason(stored: string | null | undefined): ParsedBlockReason {
  if (!stored) return { code: null, note: null }
  if (isCode(stored)) return { code: stored, note: null }
  if (stored.startsWith(`other${NOTE_SEPARATOR}`)) {
    return { code: 'other', note: stored.slice('other'.length + 1) || null }
  }
  const legacy = LEGACY_REASONS[stored]
  if (legacy) return { code: legacy, note: null }
  if (stored.startsWith(SYNC_PREFIX)) return { code: null, note: stored }
  return { code: 'other', note: stored }
}

/** Human-readable reason; `translate` receives `reasons.<code>`. */
export function formatBlockReason(
  stored: string | null | undefined,
  translate: (key: string) => string,
): string {
  if (stored?.startsWith(SYNC_PREFIX)) {
    const { owners, host } = parseSyncReason(stored)
    const manual = host ? ` · ${formatBlockReason(host, translate)}` : ''
    return encodeSyncReason({ owners, host: null }) + manual
  }
  const { code, note } = parseBlockReason(stored)
  if (!code) return note ?? ''
  const label = translate(`reasons.${code}`)
  return note ? `${label}: ${note}` : label
}
