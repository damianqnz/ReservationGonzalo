import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import mockMessages from '../../../../messages/en.json'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'
import { pageCount, parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { reservationsSearchHref } from '@/app/dashboard/reservations/searchHref'

// Real English strings with {placeholder} interpolation, standing in for next-intl's
// server-side useTranslations (non-async Server Components are supported by next-intl).
jest.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
    const msg = ns.split('.').concat(key.split('.')).reduce<unknown>(
      (o, k) => (o as Record<string, unknown>)[k],
      mockMessages,
    )
    return String(msg).replace(/\{(\w+)\}/g, (_, k) => String(values[k]))
  },
}))

describe('parsePagination (S26)', () => {
  it('defaults to page 1 with the default size', () => {
    expect(parsePagination({}, { defaultSize: 12 })).toEqual({ page: 1, pageSize: 12, skip: 0 })
  })

  it('derives skip from page and size', () => {
    expect(parsePagination({ page: '3', pageSize: '10' })).toEqual({ page: 3, pageSize: 10, skip: 20 })
  })

  it.each(['0', '-4', 'abc', '', '1.5x'])('falls back to page 1 for page=%j', (page) => {
    expect(parsePagination({ page }).page).toBe(1)
  })

  it('clamps pageSize to [1, maxSize] and falls back to the default when invalid', () => {
    expect(parsePagination({ pageSize: '9999' }, { defaultSize: 20, maxSize: 50 }).pageSize).toBe(50)
    expect(parsePagination({ pageSize: '0' }, { defaultSize: 20 }).pageSize).toBe(20)
    expect(parsePagination({ pageSize: 'x' }, { defaultSize: 20 }).pageSize).toBe(20)
  })

  it('treats null (URLSearchParams.get) like a missing value', () => {
    expect(parsePagination({ page: null, pageSize: null }, { defaultSize: 5 })).toEqual({
      page: 1,
      pageSize: 5,
      skip: 0,
    })
  })
})

describe('pageCount', () => {
  it('is at least 1 and rounds up', () => {
    expect(pageCount(0, 10)).toBe(1)
    expect(pageCount(10, 10)).toBe(1)
    expect(pageCount(11, 10)).toBe(2)
  })
})

describe('reservationsSearchHref (S27)', () => {
  it('goes to the reservations list filtered by the trimmed query', () => {
    expect(reservationsSearchHref('  Ana  ')).toBe('/dashboard/reservations?search=Ana')
  })

  it('encodes characters that would break the query string', () => {
    expect(reservationsSearchHref('a&b#c')).toBe('/dashboard/reservations?search=a%26b%23c')
  })

  it('returns null for an empty query so the topbar does not navigate', () => {
    expect(reservationsSearchHref('   ')).toBeNull()
  })
})

describe('parsePagination with a page no query could skip to', () => {
  it.each(['99999999999999999999', '9007199254740991'])('falls back to the first page for %s', (page) => {
    expect(parsePagination({ page })).toEqual({ page: 1, pageSize: 20, skip: 0 })
  })

  it('keeps a large page it can skip to, and still caps a huge size', () => {
    expect(parsePagination({ page: '1000000', pageSize: '99999999999999999999' })).toEqual({
      page: 1000000, pageSize: 100, skip: 99999900,
    })
  })
})

describe('PaginationLinks server render (S26)', () => {
  it('renders translated previous and next links keeping params', () => {
    const html = renderToStaticMarkup(
      createElement(PaginationLinks, { page: 2, totalPages: 3, total: 30, params: { q: 'x' } }),
    )
    expect(html).toContain(mockMessages.Dashboard.booking.table.previous)
    expect(html).toContain(mockMessages.Dashboard.booking.table.next)
    expect(html).toContain('Page 2 of 3 · 30 results')
    expect(html).toContain('href="?q=x"')
    expect(html).toContain('href="?q=x&amp;page=3"')
  })

  it('renders nothing for a single page', () => {
    expect(renderToStaticMarkup(createElement(PaginationLinks, { page: 1, totalPages: 1, total: 3 }))).toBe('')
  })
})
