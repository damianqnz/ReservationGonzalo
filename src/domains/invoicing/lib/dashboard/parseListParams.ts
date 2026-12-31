import { invoiceListFiltersSchema, type InvoiceListFilters } from '@/domains/invoicing/validations/dashboardSchema'
import { FILTER_KEYS } from './listParams'

type RawParams = Record<string, string | string[] | undefined>

/** The filters and page of a URL. What the API would refuse is dropped, not an error page. */
export function parseListParams(params: RawParams): { filters: InvoiceListFilters; page: number } {
  const accepted: Record<string, unknown> = {}
  for (const key of FILTER_KEYS) {
    const parsed = invoiceListFiltersSchema.safeParse({ [key]: params[key] })
    if (parsed.success && parsed.data[key] !== undefined) accepted[key] = parsed.data[key]
  }
  let result = invoiceListFiltersSchema.safeParse(accepted)
  if (!result.success) {
    delete accepted.from
    delete accepted.to
    result = invoiceListFiltersSchema.safeParse(accepted)
  }
  const page = typeof params.page === 'string' && /^[1-9]\d{0,8}$/.test(params.page) ? Number(params.page) : 1
  return { filters: result.data ?? {}, page }
}
