/** Reservations list filtered by `query`, or null when the query is blank. */
export function reservationsSearchHref(query: string): string | null {
  const q = query.trim()
  if (!q) return null
  return `/dashboard/reservations?${new URLSearchParams({ search: q })}`
}
