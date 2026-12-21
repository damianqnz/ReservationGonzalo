import { assertOk } from '@/shared/lib/feedback'
import type { AnalyticsData } from '@/domains/analytics/types'
import type { ClientRow } from '@/app/api/dashboard/clients/route'
import type { ClientStats } from './clientStats'

interface Envelope {
  data?: unknown
  total?: unknown
  stats?: unknown
}

export interface ClientsResult {
  clients: ClientRow[]
  total: number
  stats: ClientStats
}

/** GET /api/dashboard/clients?<query>; rejects on a failed or malformed response. */
export async function fetchClients(query: string, fallback: string): Promise<ClientsResult> {
  const json = (await assertOk(await fetch(`/api/dashboard/clients?${query}`), fallback)) as Envelope | null
  if (!Array.isArray(json?.data) || typeof json.total !== 'number' || !json.stats) {
    throw new Error(fallback)
  }
  return { clients: json.data as ClientRow[], total: json.total, stats: json.stats as ClientStats }
}

/** GET /api/dashboard/analytics?<params>; rejects on a failed or malformed response. */
export async function fetchAnalytics(params: URLSearchParams, fallback: string): Promise<AnalyticsData> {
  const json = (await assertOk(await fetch(`/api/dashboard/analytics?${params}`), fallback)) as Envelope | null
  if (!json?.data || typeof json.data !== 'object') throw new Error(fallback)
  return json.data as AnalyticsData
}
