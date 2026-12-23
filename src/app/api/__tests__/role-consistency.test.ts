import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET as listCoupons } from '@/app/api/coupons/route'
import { PATCH as toggleCoupon } from '@/app/api/coupons/[id]/route'
import { GET as stats } from '@/app/api/dashboard/stats/route'
import { getCouponsPage, setCouponActive } from '@/domains/pricing/services/couponService'
import { owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    $transaction: jest.fn(async () => [0, 0, 0, { _sum: { totalPrice: null } }, []]),
    booking: { count: jest.fn(), aggregate: jest.fn(), findMany: jest.fn(async () => []) },
    property: { findMany: jest.fn() },
  },
}))
jest.mock('@/domains/pricing/services/couponService', () => ({
  getCouponsPage: jest.fn(async () => ({ coupons: [], total: 0, page: 1, pageSize: 20, stats: { total: 0, active: 0, totalDiscount: 0 } })),
  createCoupon: jest.fn(),
  setCouponActive: jest.fn(async () => ({ id: 'c1', isActive: false })),
  deleteCoupon: jest.fn(),
}))

const mockAuth = auth as unknown as jest.Mock
const ctx = { params: Promise.resolve({ id: 'c1' }) }

beforeEach(() => {
  mockAuth.mockReset()
  jest.clearAllMocks()
})

describe('ADMIN is allowed wherever OWNER is (S18)', () => {
  it.each([
    ['coupons list', () => listCoupons(new NextRequest('http://localhost/api/coupons'))],
    ['coupon toggle', () => toggleCoupon(new NextRequest('http://localhost/api/coupons/c1', { method: 'PATCH', body: JSON.stringify({ isActive: false }) }), ctx)],
    ['dashboard stats', () => stats()],
  ])('%s: admin and owner pass, guest gets 403, anonymous 401', async (_name, call) => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await call()).status).toBe(200)
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await call()).status).toBe(200)
    mockAuth.mockResolvedValue({ user: guest })
    expect((await call()).status).toBe(403)
    mockAuth.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })
})

describe('coupon routes hand the caller to the service so it can scope by creator (T12)', () => {
  it.each([
    ['owner', owner1],
    ['admin', admin],
  ])('%s: the list and the toggle receive the session user', async (_name, user) => {
    mockAuth.mockResolvedValue({ user })
    await listCoupons(new NextRequest('http://localhost/api/coupons'))
    expect(getCouponsPage).toHaveBeenCalledWith(user, { page: 1, pageSize: 20 })
    await toggleCoupon(new NextRequest('http://localhost/api/coupons/c1', { method: 'PATCH', body: JSON.stringify({ isActive: false }) }), ctx)
    expect(setCouponActive).toHaveBeenCalledWith(user, 'c1', false)
  })
})
