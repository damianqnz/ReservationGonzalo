import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { GET } from '@/app/api/dashboard/stats/route'
import { owner1 } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    $transaction: jest.fn(),
    booking: { count: jest.fn(), aggregate: jest.fn(), findMany: jest.fn(async () => []) },
    property: { findMany: jest.fn() },
  },
}))

const mockAuth = auth as unknown as jest.Mock
const mockDb = db as unknown as { $transaction: jest.Mock; booking: { aggregate: jest.Mock } }

describe('GET /api/dashboard/stats revenue (T4b)', () => {
  it('reports the discounted revenue of paid bookings', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockDb.booking.aggregate.mockReturnValue('aggregate')
    mockDb.$transaction.mockResolvedValue([5, 1, 2, { _sum: { totalPrice: 300, discountAmount: 50 } }, []])

    const res = await GET()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.data.totalRevenue).toBe(250)
    expect(mockDb.booking.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ _sum: { totalPrice: true, discountAmount: true } }),
    )
  })
})
