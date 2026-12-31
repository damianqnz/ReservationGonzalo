export interface PageParams {
  page:     number
  pageSize: number
  skip:     number
}

interface PaginationOptions {
  defaultSize?: number
  maxSize?:     number
}

function positiveInt(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null
  const n = Number(value)
  return n >= 1 ? n : null
}

/**
 * Reads `page` / `pageSize` from query params. Anything that is not a positive
 * integer falls back to page 1 / the default size; the size is capped at `maxSize`.
 */
export function parsePagination(
  raw: { page?: string | null; pageSize?: string | null },
  { defaultSize = 20, maxSize = 100 }: PaginationOptions = {},
): PageParams {
  const pageSize = Math.min(positiveInt(raw.pageSize) ?? defaultSize, maxSize)
  const asked = positiveInt(raw.page) ?? 1
  // A page whose offset is no exact integer would fail the query
  const page = Number.isSafeInteger((asked - 1) * pageSize) ? asked : 1
  return { page, pageSize, skip: (page - 1) * pageSize }
}

/** Number of pages for `total` rows; at least 1 so an empty list still has a page. */
export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}
