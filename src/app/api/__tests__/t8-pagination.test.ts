import { pageCount, parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { reservationsSearchHref } from '@/app/dashboard/reservations/searchHref'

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
