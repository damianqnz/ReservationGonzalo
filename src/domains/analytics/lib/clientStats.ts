export interface ClientStats {
  total: number
  marketing: number
  topCountry: string | null
  avgSpent: number
}

interface ClientStatsInput {
  guestCountry: string | null
  acceptedMarketing: boolean
  totalSpent: number
}

/** Aggregates over the full set of clients it is given (never a page of it). */
export function computeClientStats(clients: ClientStatsInput[]): ClientStats {
  const countryCounts = new Map<string, number>()
  let marketing = 0
  let spent = 0
  for (const c of clients) {
    if (c.acceptedMarketing) marketing += 1
    spent += c.totalSpent
    if (c.guestCountry) countryCounts.set(c.guestCountry, (countryCounts.get(c.guestCountry) ?? 0) + 1)
  }
  let topCountry: string | null = null
  let topCount = 0
  for (const [code, count] of countryCounts) {
    if (count > topCount) { topCount = count; topCountry = code }
  }
  return {
    total: clients.length,
    marketing,
    topCountry,
    avgSpent: clients.length > 0 ? spent / clients.length : 0,
  }
}
