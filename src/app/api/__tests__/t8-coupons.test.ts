import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET } from '@/app/api/coupons/route'
import { PATCH } from '@/app/api/coupons/[id]/route'
import { owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))

type CouponRow = { id: string; code: string; isActive: boolean; discountValue: number; usages: { discount: number }[] }
const store: { coupons: CouponRow[] } = { coupons: [] }

jest.mock('@/shared/lib/db', () => ({
  db: {
    coupon: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        store.coupons.find((c) => c.id === where.id) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: { isActive: boolean } }) => {
        const row = store.coupons.find((c) => c.id === where.id)
        if (!row) throw new Error('Record not found')
        row.isActive = data.isActive
        return row
      }),
      findMany: jest.fn(async ({ skip = 0, take }: { skip?: number; take?: number }) =>
        store.coupons.slice(skip, take === undefined ? undefined : skip + take)),
      count: jest.fn(async ({ where }: { where?: { isActive?: boolean } } = {}) =>
        store.coupons.filter((c) => where?.isActive === undefined || c.isActive === where.isActive).length),
    },
    couponUsage: {
      aggregate: jest.fn(async () => ({ _sum: { discount: 12.5 } })),
    },
  },
}))

const mockAuth = auth as unknown as jest.Mock
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const patch = (id: string, body?: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/coupons/${id}`, {
      method: 'PATCH',
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    ctx(id),
  )

beforeEach(() => {
  mockAuth.mockResolvedValue({ user: owner1 })
  store.coupons = Array.from({ length: 5 }, (_, i) => ({
    id: `c${i}`,
    code: `CODE${i}`,
    isActive: i % 2 === 0,
    discountValue: 10,
    usages: [],
  }))
})

describe('PATCH /api/coupons/[id] sets an explicit value (S22)', () => {
  it('activates an inactive coupon', async () => {
    const res = await patch('c1', { isActive: true })
    expect(res.status).toBe(200)
    expect((await res.json()).data.coupon.isActive).toBe(true)
    expect(store.coupons[1].isActive).toBe(true)
  })

  it('is idempotent: repeating {isActive:true} keeps it active instead of toggling', async () => {
    await patch('c0', { isActive: true })
    const res = await patch('c0', { isActive: true })
    expect(res.status).toBe(200)
    expect(store.coupons[0].isActive).toBe(true)
  })

  it('deactivates with {isActive:false}', async () => {
    await patch('c0', { isActive: false })
    expect(store.coupons[0].isActive).toBe(false)
  })

  it.each([
    ['no body', undefined],
    ['invalid JSON', '{nope'],
    ['an empty object', {}],
    ['a non-boolean value', { isActive: 'yes' }],
  ])('rejects %s with 400 and leaves the coupon unchanged', async (_name, body) => {
    const res = await patch('c0', body)
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expect(store.coupons[0].isActive).toBe(true)
  })

  it('404 for an unknown coupon', async () => {
    expect((await patch('nope', { isActive: true })).status).toBe(404)
  })

  it('403 for guests and 401 for anonymous callers, without touching data', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    expect((await patch('c1', { isActive: true })).status).toBe(403)
    mockAuth.mockResolvedValue(null)
    expect((await patch('c1', { isActive: true })).status).toBe(401)
    expect(store.coupons[1].isActive).toBe(false)
  })

  it('lets ADMIN set the flag', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await patch('c1', { isActive: true })).status).toBe(200)
  })
})

describe('GET /api/coupons pagination (S26)', () => {
  const get = (qs: string) => GET(new NextRequest(`http://localhost/api/coupons${qs}`))

  it('returns the requested page with total and whole-list stats', async () => {
    const res = await get('?page=2&pageSize=2')
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(body.data.coupons.map((c: { id: string }) => c.id)).toEqual(['c2', 'c3'])
    expect(body.data).toMatchObject({
      total: 5,
      page: 2,
      pageSize: 2,
      stats: { total: 5, active: 3, totalDiscount: 12.5 },
    })
    expect(body.error).toBeNull()
  })

  it('falls back to page 1 on garbage input', async () => {
    const body = await (await get('?page=abc')).json()
    expect(body.data.page).toBe(1)
    expect(body.data.coupons[0].id).toBe('c0')
  })

  it('still rejects guests', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    expect((await get('')).status).toBe(403)
  })
})
