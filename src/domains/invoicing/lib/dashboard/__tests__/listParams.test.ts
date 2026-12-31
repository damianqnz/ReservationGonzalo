import { activeFilterCount, detailHref, listHref } from '../listParams'
import { parseListParams } from '../parseListParams'

describe('filters live in the URL (S14)', () => {
  const full = {
    customer: 'Ana & Co', from: '2026-01-01', to: '2026-02-01', status: 'FAILED' as const, booking: 'RG-1', series: '7',
  }

  it('reads them back exactly as written, with the page', () => {
    const url = new URL(listHref(full, 3), 'http://x')
    expect(url.pathname).toBe('/dashboard/facturacion')
    expect(parseListParams(Object.fromEntries(url.searchParams))).toEqual({ filters: full, page: 3 })
  })

  it('writes nothing for empty filters or the first page', () => {
    expect(listHref({ customer: '  ' }, 1)).toBe('/dashboard/facturacion')
  })

  it('drops what it cannot use instead of failing', () => {
    expect(parseListParams({ status: 'NOPE', from: 'yesterday', customer: ['a', 'b'], page: '-2', junk: '1' })).toEqual({
      filters: {},
      page: 1,
    })
    expect(parseListParams({ from: '2026-03-01', to: '2026-01-01', booking: 'RG' })).toEqual({
      filters: { booking: 'RG' },
      page: 1,
    })
  })

  it('counts the filters behind the button, not the search box', () => {
    expect(activeFilterCount(full)).toBe(5)
    expect(activeFilterCount({ customer: 'Ana' })).toBe(0)
  })

  it('carries the list to the detail and only ever back to the list', () => {
    const url = new URL(detailHref('i1', { status: 'FAILED' }, 2), 'http://x')
    expect(url.pathname).toBe('/dashboard/facturacion/i1')
    expect(url.searchParams.get('list')).toBe('status=FAILED&page=2')
    expect(detailHref('i1', {}, 1)).toBe('/dashboard/facturacion/i1')
  })
})
