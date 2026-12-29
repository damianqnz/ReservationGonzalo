import { listReviewsPaginated, getPublishedReviewsForProperty } from '../reviewService'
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

describe('getPublishedReviewsForProperty (S5)', () => {
  it('reads only published, non-rejected reviews of the given property, newest first', async () => {
    mockDb.review.findMany.mockResolvedValue([
      {
        id: 'r1',
        guestName: 'María García',
        rating: 5,
        comment: 'Muito bom.',
        source: 'WEBSITE',
        stayDate: null,
        ownerReply: 'Obrigado!',
        booking: { checkIn: new Date(2026, 4, 15) },
      },
      {
        id: 'r2',
        guestName: 'John Smith',
        rating: 4,
        comment: null,
        source: 'AIRBNB',
        stayDate: new Date(2026, 3, 15),
        ownerReply: null,
        booking: null,
      },
    ])

    const res = await getPublishedReviewsForProperty('p1')

    expect(mockDb.review.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { propertyId: 'p1', isPublished: true, isRejected: false },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    )
    expect(res).toEqual([
      {
        id: 'r1',
        guestName: 'María',
        rating: 5,
        comment: 'Muito bom.',
        ownerReply: 'Obrigado!',
        source: 'WEBSITE',
        stayDate: null,
        checkIn: new Date(2026, 4, 15),
      },
      {
        id: 'r2',
        guestName: 'John',
        rating: 4,
        comment: null,
        ownerReply: null,
        source: 'AIRBNB',
        stayDate: new Date(2026, 3, 15),
        checkIn: null,
      },
    ])
  })

  it('reads every published review when no limit is asked for', async () => {
    mockDb.review.findMany.mockResolvedValue([])

    await getPublishedReviewsForProperty('p1', null)

    expect(mockDb.review.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: undefined }))
  })

  it('returns [] instead of throwing when the database fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    mockDb.review.findMany.mockRejectedValue(new Error('connection lost'))

    await expect(getPublishedReviewsForProperty('p1')).resolves.toEqual([])
    expect(error).toHaveBeenCalledWith('[ReviewService/getPublishedReviewsForProperty]', expect.any(Error))
    error.mockRestore()
  })
})
