import { listReviewsPaginated } from '../reviewService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: { review: { findMany: jest.fn(), count: jest.fn() } },
}))

const mockDb = db as unknown as { review: { findMany: jest.Mock; count: jest.Mock } }

beforeEach(() => jest.resetAllMocks())

describe('listReviewsPaginated (S26)', () => {
  it('returns one page with the total and counters over the whole scope', async () => {
    mockDb.review.findMany.mockResolvedValue([{ id: 'r21' }])
    // total, pending, approved, rejected
    mockDb.review.count
      .mockResolvedValueOnce(41)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(30)
      .mockResolvedValueOnce(6)

    const res = await listReviewsPaginated({ userId: 'o1', role: 'OWNER', page: 3, pageSize: 10 })

    expect(res).toEqual({
      reviews: [{ id: 'r21' }],
      total: 41,
      page: 3,
      pageSize: 10,
      stats: { total: 41, pending: 5, approved: 30, rejected: 6 },
    })
    expect(mockDb.review.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 10, orderBy: { createdAt: 'desc' } }),
    )
  })

  it('keeps the owner scope on the page query and every counter', async () => {
    mockDb.review.findMany.mockResolvedValue([])
    mockDb.review.count.mockResolvedValue(0)

    await listReviewsPaginated({ userId: 'o1', role: 'OWNER', page: 1, pageSize: 10 })

    expect(mockDb.review.findMany.mock.calls[0][0].where).toMatchObject({ property: { ownerId: 'o1' } })
    for (const [arg] of mockDb.review.count.mock.calls) {
      expect(arg.where).toMatchObject({ property: { ownerId: 'o1' } })
    }
  })

  it('does not scope an ADMIN, and applies the status filter to the page but not the stats', async () => {
    mockDb.review.findMany.mockResolvedValue([])
    mockDb.review.count.mockResolvedValue(0)

    await listReviewsPaginated({ userId: 'a1', role: 'ADMIN', status: 'pending', page: 1, pageSize: 10 })

    const pageWhere = mockDb.review.findMany.mock.calls[0][0].where
    expect(pageWhere.property).toBeUndefined()
    expect(pageWhere).toMatchObject({ isPublished: false, isRejected: false })
    // the stat counters never include the status filter
    const statWheres = mockDb.review.count.mock.calls.slice(1).map(([a]) => a.where)
    expect(statWheres).toHaveLength(3)
  })
})
