import { assertOk } from '@/shared/lib/feedback'
import type { AnalyticsData } from '@/domains/analytics/types'
import type { ClientRow } from '@/app/api/dashboard/clients/route'
import type { ClientStats } from './clientStats'

interface Envelope {
  data?: unknown
}

interface ClientsPayload {
  clients?: unknown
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
  const data = json?.data as ClientsPayload | null | undefined
  if (!data || !Array.isArray(data.clients) || typeof data.total !== 'number' || !data.stats) {
    throw new Error(fallback)
  }
  return { clients: data.clients as ClientRow[], total: data.total, stats: data.stats as ClientStats }
}

/** GET /api/dashboard/analytics?<params>; rejects on a failed or malformed response. */
export async function fetchAnalytics(params: URLSearchParams, fallback: string): Promise<AnalyticsData> {
  const json = (await assertOk(await fetch(`/api/dashboard/analytics?${params}`), fallback)) as Envelope | null
  if (!json?.data || typeof json.data !== 'object') throw new Error(fallback)
  return json.data as AnalyticsData
}

/** GET /api/dashboard/analytics/export?<params>; resolves with the CSV blob and its filename. */
export async function fetchAnalyticsExport(
  params: URLSearchParams,
  fallback: string,
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(`/api/dashboard/analytics/export?${params}`)
  if (!res.ok) {
    await assertOk(res, fallback) // throws with the server message
    throw new Error(fallback)
  }
  const disposition = res.headers.get('Content-Disposition') ?? ''
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'analytics.csv'
  return { blob: await res.blob(), filename }
}
