const MINUTE_MS = 60_000

/** A claim still PENDING after this belongs to a run that died. */
export const STALE_CLAIM_MS = 5 * MINUTE_MS
/** A host send this soon after the last one is a double click. */
export const JUST_SENT_MS = MINUTE_MS
export const MAX_ATTEMPTS = 5
/** Wait after the 1st, 2nd, 3rd and 4th failed attempt. */
const BACKOFF_MS = [10, 30, 120, 360].map((minutes) => minutes * MINUTE_MS)

interface Attempted {
  status: 'PENDING' | 'SENT' | 'FAILED'
  attempts: number
  updatedAt: Date
}

export function isInFlight(row: Attempted, now: Date): boolean {
  // No attempt yet: queued, so anyone may claim it
  return row.status === 'PENDING' && row.attempts > 0 && now.getTime() - row.updatedAt.getTime() < STALE_CLAIM_MS
}

/** Whether an automatic message that failed, or was interrupted, may be tried again. */
export function canRetry(row: Attempted, now: Date): boolean {
  if (row.status === 'SENT' || row.attempts >= MAX_ATTEMPTS) return false
  if (row.attempts === 0) return true
  const waited = now.getTime() - row.updatedAt.getTime()
  return row.status === 'PENDING' ? waited >= STALE_CLAIM_MS : waited >= BACKOFF_MS[row.attempts - 1]
}
