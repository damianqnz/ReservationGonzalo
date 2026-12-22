import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET } from '@/app/api/reviews/route'
import { listReviewsPaginated } from '@/domains/review/services/reviewService'
import { owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/domains/review/services/reviewService', () => ({
  listReviewsPaginated: jest.fn(async (q: { page: number; pageSize: number }) => ({
    reviews: [{ id: 'r1' }],
    total: 41,
    page: q.page,
    pageSize: q.pageSize,
    stats: { total: 41, pending: 1, approved: 38, rejected: 2 },
  })),
}))

const mockAuth = auth as unknown as jest.Mock
const mockList = listReviewsPaginated as unknown as jest.Mock
const req = (qs = '') => new NextRequest(`http://localhost/api/reviews${qs}`)

beforeEach(() => {
  mockList.mockClear()
  mockAuth.mockResolvedValue({ user: owner1 })
})

describe('GET /api/reviews pagination (S26)', () => {
  it('returns one page with its totals, scoped to the caller', async () => {
    const res = await GET(req('?page=2&pageSize=10'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      data: {
        reviews: [{ id: 'r1' }],
        total: 41,
        page: 2,
        pageSize: 10,
        stats: { total: 41, pending: 1, approved: 38, rejected: 2 },
      },
      error: null,
    })
    expect(mockList).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'o1', role: 'OWNER', page: 2, pageSize: 10, status: 'all', source: 'all' }),
    )
  })

  it('defaults to page 1 of 20 and caps the page size at 100', async () => {
    await GET(req())
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 20 }))
    await GET(req('?pageSize=5000&page=abc'))
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, pageSize: 100 }))
  })

  it('forwards the filters and the admin role', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    await GET(req('?status=pending&source=AIRBNB&propertyId=p1'))
    expect(mockList).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'a1', role: 'ADMIN', status: 'pending', source: 'AIRBNB', propertyId: 'p1' }),
    )
  })

  it('rejects guests and anonymous callers before reading anything', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    expect((await GET(req())).status).toBe(403)
    mockAuth.mockResolvedValue(null)
    expect((await GET(req())).status).toBe(401)
    expect(mockList).not.toHaveBeenCalled()
  })
})
