import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET } from '@/app/api/dashboard/analytics/export/route'
import { computeAnalytics } from '@/domains/analytics/services/analyticsService'
import { owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'
import type { AnalyticsData } from '@/domains/analytics/types'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/domains/analytics/services/analyticsService', () => ({ computeAnalytics: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const mockCompute = computeAnalytics as jest.Mock
const req = (qs = '') => new NextRequest(`http://localhost/api/dashboard/analytics/export${qs}`)

function data(): Pick<
  AnalyticsData,
  'yearTotals' | 'bookingsByMonth' | 'byProperty' | 'bySource' | 'byNationality' | 'byStatus'
> {
  return {
    bookingsByMonth: [{ month: '5', bookings: 2, revenue: 250 }],
    byNationality: [{ country: 'PT', countryName: 'Portugal', bookings: 2 }],
    byProperty: [
      { propertyId: 'p1', propertyTitle: '=HYPERLINK("http://evil")', bookings: 2, revenue: 250, occupancyRate: 3 },
    ],
    byStatus: [{ status: 'CONFIRMED', count: 2 }],
    bySource: [{ source: 'WEBSITE', count: 2 }],
    yearTotals: { bookings: 2, revenue: 250, prevBookings: 1, prevRevenue: 100 },
  }
}

beforeEach(() => {
  mockAuth.mockReset()
  mockCompute.mockReset()
  mockCompute.mockResolvedValue(data())
})

describe('GET /api/dashboard/analytics/export (S27)', () => {
  it('401 anonymous, 403 guest, and never computes anything for them', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await GET(req())).status).toBe(401)
    mockAuth.mockResolvedValue({ user: guest })
    expect((await GET(req())).status).toBe(403)
    expect(mockCompute).not.toHaveBeenCalled()
  })

  it('400 for invalid params', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await GET(req('?year=abc'))
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expect(mockCompute).not.toHaveBeenCalled()
  })

  it('scopes an owner to their own data, like /api/dashboard/analytics', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    await GET(req('?year=2026&propertyId=p2'))
    expect(mockCompute).toHaveBeenCalledWith('o1', 2026, 'p2')
  })

  it('leaves an ADMIN unscoped', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    await GET(req('?year=2026'))
    expect(mockCompute).toHaveBeenCalledWith(null, 2026, undefined)
  })

  it('answers with a UTF-8 BOM CSV attachment of the view', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await GET(req('?year=2026'))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="analytics-2026.csv"')
    const bytes = new Uint8Array(await res.clone().arrayBuffer())
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = await res.text()
    expect(text).toContain('250')
    expect(text).toContain('Portugal')
  })

  it('neutralises spreadsheet formulas in cells', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const text = await (await GET(req('?year=2026'))).text()
    expect(text).not.toMatch(/(^|,)=HYPERLINK/m)
    expect(text).toContain(`"'=HYPERLINK(""http://evil"")"`)
  })

  it('500 with the {data,error} envelope when computing fails', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockCompute.mockRejectedValue(new Error('db down'))
    const res = await GET(req())
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'An unexpected error occurred.' })
  })
})
