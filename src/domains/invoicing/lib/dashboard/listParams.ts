// Imported by client components: only types from the schema, which carries Prisma
import type { InvoiceListFilters } from '@/domains/invoicing/validations/dashboardSchema'

export const LIST_PATH = '/dashboard/facturacion'
export const FILTER_KEYS = ['customer', 'from', 'to', 'status', 'booking', 'series'] as const

export function listQuery(filters: InvoiceListFilters, page = 1): string {
  const query = new URLSearchParams()
  for (const key of FILTER_KEYS) {
    const value = filters[key]?.trim()
    if (value) query.set(key, value)
  }
  if (page > 1) query.set('page', String(page))
  return query.toString()
}

const withQuery = (path: string, query: string) => (query ? `${path}?${query}` : path)

export const listHref = (filters: InvoiceListFilters, page = 1): string => withQuery(LIST_PATH, listQuery(filters, page))

/** The detail address remembers the list it was opened from. */
export function detailHref(id: string, filters: InvoiceListFilters, page: number): string {
  const list = listQuery(filters, page)
  return withQuery(`${LIST_PATH}/${id}`, list && new URLSearchParams({ list }).toString())
}

/** The filters behind the Filters button: the search box shows its own. */
export const activeFilterCount = (filters: InvoiceListFilters): number =>
  FILTER_KEYS.filter((key) => key !== 'customer' && filters[key]).length
