import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET } from '@/app/api/coupons/route'
import { PATCH, DELETE } from '@/app/api/coupons/[id]/route'
import { owner1, owner2, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))

type CouponRow = {
  id: string
  code: string
  isActive: boolean
  discountValue: number
  createdById: string | null
  usages: { discount: number }[]
}
const store: { coupons: CouponRow[] } = { coupons: [] }

type Where = { id?: string; createdById?: string; isActive?: boolean }
const matches = (c: CouponRow, where: Where = {}) =>
  (where.id === undefined || c.id === where.id) &&
  (where.createdById === undefined || c.createdById === where.createdById) &&
  (where.isActive === undefined || c.isActive === where.isActive)

jest.mock('@/shared/lib/db', () => ({
  db: {
    coupon: {
      findFirst: jest.fn(async ({ where }: { where: Where }) =>
        store.coupons.find((c) => matches(c, where)) ?? null),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: { isActive: boolean } }) => {
        const row = store.coupons.find((c) => c.id === where.id)
        if (!row) throw new Error('Record not found')
        row.isActive = data.isActive
        return row
      }),
      delete: jest.fn(async ({ where }: { where: { id: string } }) => {
        const idx = store.coupons.findIndex((c) => c.id === where.id)
        if (idx < 0) throw new Error('Record not found')
        return store.coupons.splice(idx, 1)[0]
      }),
      findMany: jest.fn(async ({ where, skip = 0, take }: { where?: Where; skip?: number; take?: number }) =>
        store.coupons.filter((c) => matches(c, where)).slice(skip, take === undefined ? undefined : skip + take)),
      count: jest.fn(async ({ where }: { where?: Where } = {}) =>
        store.coupons.filter((c) => matches(c, where)).length),
    },
    couponUsage: {
      count: jest.fn(async ({ where }: { where: { couponId: string } }) =>
        store.coupons.find((c) => c.id === where.couponId)?.usages.length ?? 0),
      aggregate: jest.fn(async ({ where }: { where?: { coupon?: { createdById?: string } } } = {}) => ({
        _sum: {
          discount: store.coupons
            .filter((c) => where?.coupon?.createdById === undefined || c.createdById === where.coupon.createdById)
            .flatMap((c) => c.usages)
            .reduce((sum, u) => sum + u.discount, 0),
        },
      })),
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
    createdById: 'o1',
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
      stats: { total: 5, active: 3, totalDiscount: 0 },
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

describe('coupons are visible and editable only by their creator and ADMIN (T12)', () => {
  const get = () => GET(new NextRequest('http://localhost/api/coupons'))
  const del = (id: string) =>
    DELETE(new NextRequest(`http://localhost/api/coupons/${id}`, { method: 'DELETE' }), ctx(id))

  beforeEach(() => {
    store.coupons = [
      { id: 'a1', code: 'A1', isActive: true, discountValue: 10, createdById: 'o1', usages: [{ discount: 5 }] },
      { id: 'a2', code: 'A2', isActive: false, discountValue: 10, createdById: 'o1', usages: [] },
      { id: 'b1', code: 'B1', isActive: true, discountValue: 20, createdById: 'o2', usages: [{ discount: 7 }] },
    ]
  })

  it('an OWNER lists only their coupons, with stats over that visible set', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const body = await (await get()).json()
    expect(body.data.coupons.map((c: { id: string }) => c.id)).toEqual(['a1', 'a2'])
    expect(body.data).toMatchObject({ total: 2, stats: { total: 2, active: 1, totalDiscount: 5 } })

    mockAuth.mockResolvedValue({ user: owner2 })
    const other = await (await get()).json()
    expect(other.data.coupons.map((c: { id: string }) => c.id)).toEqual(['b1'])
    expect(other.data.stats).toEqual({ total: 1, active: 1, totalDiscount: 7 })
  })

  it('ADMIN lists every coupon and the stats cover all of them', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    const body = await (await get()).json()
    expect(body.data.coupons.map((c: { id: string }) => c.id)).toEqual(['a1', 'a2', 'b1'])
    expect(body.data.stats).toEqual({ total: 3, active: 2, totalDiscount: 12 })
  })

  it("owner A cannot toggle owner B's coupon: same 404 as a missing one, nothing changes", async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const foreign = await patch('b1', { isActive: false })
    const missing = await patch('zzz', { isActive: false })
    expect(foreign.status).toBe(404)
    expect(await foreign.json()).toEqual(await missing.json())
    expect(store.coupons.find((c) => c.id === 'b1')?.isActive).toBe(true)
  })

  it("owner A cannot delete owner B's coupon: same 404 as a missing one, the coupon stays", async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const foreign = await del('b1')
    const missing = await del('zzz')
    expect(foreign.status).toBe(404)
    expect(await foreign.json()).toEqual(await missing.json())
    expect(store.coupons.map((c) => c.id)).toContain('b1')
  })

  it('an OWNER can still toggle and delete their own coupon', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await patch('a2', { isActive: true })).status).toBe(200)
    expect(store.coupons.find((c) => c.id === 'a2')?.isActive).toBe(true)
    expect((await del('a2')).status).toBe(200)
    expect(store.coupons.map((c) => c.id)).not.toContain('a2')
  })

  it("ADMIN can toggle and delete any creator's coupon", async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await patch('b1', { isActive: false })).status).toBe(200)
    expect(store.coupons.find((c) => c.id === 'b1')?.isActive).toBe(false)
    store.coupons.find((c) => c.id === 'b1')!.usages = []
    expect((await del('b1')).status).toBe(200)
    expect(store.coupons.map((c) => c.id)).not.toContain('b1')
  })

  it('deleting a coupon with usages is still a 409 for its creator (PRESERVE)', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await del('a1')).status).toBe(409)
    expect(store.coupons.map((c) => c.id)).toContain('a1')
  })
})
