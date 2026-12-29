// ─── Calendar / iCal types ────────────────────────────────────────────────────

export interface SyncResult {
  syncedDates: number
  source: string
  /** Events whose dates could not be read; when above 0 nothing was freed */
  unreadable: number
}
