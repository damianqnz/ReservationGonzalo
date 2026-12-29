import {
  applyCoupon,
  validateCoupon,
  revokeCouponUsage,
  CouponConflictError,
  getCouponsPage,
  getCoupons,
  setCouponActive,
  deleteCoupon,
  createCoupon,
} from '../couponService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn(), findFirst: jest.fn() },
    coupon: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    couponUsage: { aggregate: jest.fn(), count: jest.fn() },
    $transaction: jest.fn(),
  },
}))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; findFirst: jest.Mock }
  coupon: {
    findFirst: jest.Mock
    findUnique: jest.Mock
    findMany: jest.Mock
    count: jest.Mock
    update: jest.Mock
    create: jest.Mock
    delete: jest.Mock
  }
  couponUsage: { aggregate: jest.Mock; count: jest.Mock }
  $transaction: jest.Mock
}

function makeTx(overrides: Record<string, jest.Mock> = {}) {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    couponUsage: {
      create: jest.fn().mockResolvedValue({ id: 'usage-1' }),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      delete: jest.fn().mockResolvedValue({}),
    },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    booking: {
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    ...overrides,
  }
  mockDb.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx))
  return tx
}

beforeEach(() => {
  jest.resetAllMocks()
})

describe('validateCoupon — final price (S4)', () => {
  it('reports finalPrice = totalPrice − discount from the shared helper', async () => {
    mockDb.booking.findUnique.mockResolvedValue({
      totalPrice: 200,
      cleaningFee: 0,
      securityDeposit: 0,
      nights: 3,
      status: 'PENDING',
      couponUsage: null,
    })
    mockDb.coupon.findFirst.mockResolvedValue({
      id: 'c1',
      code: 'SAVE10',
      type: 'PERCENTAGE',
      discountValue: 10,
      description: null,
      isActive: true,
      expiresAt: null,
      maxUses: null,
      currentUses: 0,
      minNights: null,
      minOrderAmount: null,
    })

    const result = await validateCoupon('SAVE10', 'b1', 'ana@example.com')
    expect(result).toMatchObject({ valid: true, discount: 20, finalPrice: 180 })
  })
})

describe('validateCoupon — sub-minimum final price (S4, part C)', () => {
  function givenCoupon(type: string, discountValue: number, totalPrice: number) {
    mockDb.booking.findUnique.mockResolvedValue({
      totalPrice,
      cleaningFee: 0,
      securityDeposit: 0,
      nights: 3,
      status: 'PENDING',
      couponUsage: null,
    })
    mockDb.coupon.findFirst.mockResolvedValue({
      id: 'c1',
      code: 'X',
      type,
      discountValue,
      description: null,
      isActive: true,
      expiresAt: null,
      maxUses: null,
      currentUses: 0,
      minNights: null,
      minOrderAmount: null,
    })
  }

  it('rejects a coupon leaving 0 < final price < €0.50 with a clear error and the BELOW_MINIMUM code', async () => {
    givenCoupon('FIXED_AMOUNT', 99.7, 100) // final price €0.30

    const result = await validateCoupon('X', 'b1', 'ana@example.com')

    expect(result).toEqual({
      valid: false,
      error: expect.stringMatching(/0\.50/),
      code: 'BELOW_MINIMUM',
    })
  })

  it('rejects the highest sub-minimum price (€0.49)', async () => {
    givenCoupon('FIXED_AMOUNT', 99.51, 100)
    expect(await validateCoupon('X', 'b1', 'a@b.c')).toMatchObject({ valid: false, code: 'BELOW_MINIMUM' })
  })

  it('allows a final price of exactly €0.50', async () => {
    givenCoupon('FIXED_AMOUNT', 99.5, 100)
    expect(await validateCoupon('X', 'b1', 'a@b.c')).toMatchObject({ valid: true, discount: 99.5, finalPrice: 0.5 })
  })

  it('allows a final price of exactly 0 (100% coupon: confirmed without payment)', async () => {
    givenCoupon('PERCENTAGE', 100, 100)
    expect(await validateCoupon('X', 'b1', 'a@b.c')).toMatchObject({ valid: true, discount: 100, finalPrice: 0 })
  })

  it('does not record anything while validating', async () => {
    givenCoupon('FIXED_AMOUNT', 99.7, 100)
    await validateCoupon('X', 'b1', 'a@b.c')
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })
})

describe('validateCoupon — percentage saved above 100', () => {
  it('never discounts more than the price', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ totalPrice: 200, cleaningFee: 0, securityDeposit: 0, nights: 2, status: 'PENDING', couponUsage: null })
    mockDb.coupon.findFirst.mockResolvedValue({
      id: 'c1', type: 'PERCENTAGE', discountValue: 150, description: null, isActive: true,
      expiresAt: null, maxUses: null, currentUses: 0, minNights: null, minOrderAmount: null,
    })
    await expect(validateCoupon('BIG', 'b1', 'a@example.com')).resolves.toMatchObject({ discount: 200, finalPrice: 0 })
  })
})

describe('CouponConflictError', () => {
  it('carries the stable COUPON_CONFLICT code and status 409', () => {
    const err = new CouponConflictError('x')
    expect(err.code).toBe('COUPON_CONFLICT')
    expect(err.status).toBe(409)
  })
})

describe('revokeCouponUsage (rollback of a redemption)', () => {
  it('deletes the usage, releases the redemption and clears the discount in one transaction', async () => {
    const tx = makeTx()
    tx.couponUsage.findUnique.mockResolvedValue({ id: 'usage-1', couponId: 'c1' })
    tx.coupon.updateMany.mockResolvedValue({ count: 1 })

    await revokeCouponUsage('b1')

    expect(tx.couponUsage.findUnique).toHaveBeenCalledWith({
      where: { bookingId: 'b1' },
      select: { id: true, couponId: true },
    })
    expect(tx.couponUsage.delete).toHaveBeenCalledWith({ where: { id: 'usage-1' } })
    expect(tx.coupon.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', currentUses: { gt: 0 } },
      data: { currentUses: { decrement: 1 } },
    })
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: 'b1' },
      data: { discountAmount: 0 },
    })
  })

  it('is a no-op when the booking has no usage', async () => {
    const tx = makeTx()

    await revokeCouponUsage('b1')

    expect(tx.couponUsage.delete).not.toHaveBeenCalled()
    expect(tx.coupon.updateMany).not.toHaveBeenCalled()
    expect(tx.booking.update).not.toHaveBeenCalled()
  })
})

describe('revokeCouponUsage on a booking paid meanwhile', () => {
  it('keeps its coupon', async () => {
    const tx = makeTx()
    tx.booking.updateMany.mockResolvedValue({ count: 0 })

    await revokeCouponUsage('b1')

    expect(tx.couponUsage.findUnique).not.toHaveBeenCalled()
  })
})

describe('applyCoupon (S5 — atomic redemption)', () => {
  it('records the usage, claims one redemption conditionally and stores the discount on the booking', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: 5 })
    const tx = makeTx()

    await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20)

    expect(tx.couponUsage.create).toHaveBeenCalledWith({
      data: { couponId: 'c1', bookingId: 'b1', guestEmail: 'ana@example.com', discount: 20 },
    })
    expect(tx.coupon.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', currentUses: { lt: 5 } },
      data: { currentUses: { increment: 1 } },
    })
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', status: 'PENDING', paymentStatus: 'UNPAID' },
      data: { discountAmount: 20 },
    })
  })

  it('has no usage ceiling for a coupon without maxUses', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: null })
    const tx = makeTx()

    await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20)

    expect(tx.coupon.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { currentUses: { increment: 1 } },
    })
  })

  it('rejects with a 409 conflict when the last redemption was already taken, leaving the booking untouched', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: 1 })
    makeTx({ coupon: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } as never })

    const err = await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(CouponConflictError)
    expect((err as CouponConflictError).status).toBe(409)
    expect((err as CouponConflictError).message).toMatch(/limite/)
  })

  it('maps a duplicate use for the same booking (P2002) to 409 "Coupon already applied"', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: 5 })
    const tx = makeTx({
      couponUsage: {
        create: jest.fn().mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' })),
      } as never,
    })

    const err = await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(CouponConflictError)
    expect((err as CouponConflictError).status).toBe(409)
    expect((err as CouponConflictError).message).toBe('Coupon already applied')
    expect(tx.coupon.updateMany).not.toHaveBeenCalled()
  })

  it('does NOT map a P2002 from another statement (booking update) to "Coupon already applied" (L13 R4-005)', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: 5 })
    makeTx({
      booking: {
        updateMany: jest.fn().mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' })),
        findFirst: jest.fn().mockResolvedValue(null),
      } as never,
    })

    const err = await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20).catch((e: unknown) => e)

    expect(err).not.toBeInstanceOf(CouponConflictError)
    expect((err as { code?: string }).code).toBe('P2002')
  })

  it('lets unexpected errors through unchanged', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: 5 })
    makeTx({ couponUsage: { create: jest.fn().mockRejectedValue(new Error('db down')) } as never })

    await expect(applyCoupon('SAVE10', 'b1', 'ana@example.com', 20)).rejects.toThrow('db down')
  })

  it('never lets concurrent redemptions exceed maxUses', async () => {
    // Fake "database": the conditional update is the only gate on currentUses.
    const state = { currentUses: 0, usages: new Set<string>() }
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: 2 })
    mockDb.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => {
      const staged = new Set<string>()
      let incremented = false
      const tx = {
        couponUsage: {
          create: async ({ data }: { data: { bookingId: string } }) => {
            staged.add(data.bookingId)
            return { id: data.bookingId }
          },
        },
        coupon: {
          updateMany: async ({ where }: { where: { currentUses?: { lt: number } } }) => {
            await Promise.resolve()
            if (where.currentUses && state.currentUses >= where.currentUses.lt) return { count: 0 }
            state.currentUses++
            incremented = true
            return { count: 1 }
          },
        },
        booking: { updateMany: async () => ({ count: 1 }) },
      }
      try {
        const out = await fn(tx)
        staged.forEach((id) => state.usages.add(id))
        return out
      } catch (e) {
        if (incremented) state.currentUses--
        throw e
      }
    })

    const results = await Promise.allSettled(
      ['b1', 'b2', 'b3', 'b4'].map((id) => applyCoupon('SAVE10', id, `${id}@example.com`, 10)),
    )

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2)
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2)
    expect(state.currentUses).toBe(2)
    expect(state.usages.size).toBe(2)
  })
})

describe('applyCoupon on a booking that stopped being payable (L10)', () => {
  it('writes the discount only while PENDING and UNPAID, before consuming anything', async () => {
    const tx = makeTx()
    tx.booking.updateMany.mockResolvedValue({ count: 0 })
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: null, type: 'PERCENTAGE' })

    await expect(applyCoupon('SAVE10', 'b1', 'ana@example.com', 20)).rejects.toMatchObject({
      code: 'BOOKING_NOT_PAYABLE',
    })

    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', status: 'PENDING', paymentStatus: 'UNPAID' },
      data: { discountAmount: 20 },
    })
    expect(tx.couponUsage.create).not.toHaveBeenCalled()
    expect(tx.coupon.updateMany).not.toHaveBeenCalled()
  })
})

describe('applyCoupon — FIRST_BOOKING eligibility inside the transaction (S5 follow-up)', () => {
  const FIRST_MESSAGE = 'Este cupão é apenas para a primeira reserva.'

  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-21T10:00:00.000Z'))
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: null, type: 'FIRST_BOOKING' })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('takes the per-email advisory lock as the first statement of the transaction, before any read or write', async () => {
    const tx = makeTx()
    const order: string[] = []
    tx.$executeRaw.mockImplementation(async (_s: TemplateStringsArray, ...v: unknown[]) => {
      order.push(`lock:${v[0]}`)
      return 1
    })
    tx.booking.findFirst.mockImplementation(async () => (order.push('booking-check'), null))
    tx.couponUsage.findFirst.mockImplementation(async () => (order.push('usage-check'), null))
    tx.couponUsage.create.mockImplementation(async () => (order.push('insert'), { id: 'u' }))

    await applyCoupon('FIRST', 'b1', 'Ana@Example.COM', 20)

    expect(order[0]).toBe('lock:coupon-first-booking:ana@example.com')
    expect(tx.$executeRaw.mock.calls[0][0].join('?')).toMatch(
      /pg_advisory_xact_lock\(hashtext\(\?\)\)/,
    )
    expect(order.indexOf('insert')).toBeGreaterThan(order.indexOf('booking-check'))
    expect(order.indexOf('insert')).toBeGreaterThan(order.indexOf('usage-check'))
  })

  it('applies the coupon when the guest has no confirmed booking and no other first-booking usage', async () => {
    const tx = makeTx()

    await expect(applyCoupon('FIRST', 'b1', 'ana@example.com', 20)).resolves.toEqual({ id: 'usage-1' })

    expect(tx.booking.findFirst).toHaveBeenCalledWith({
      where: {
        guestEmail: { equals: 'ana@example.com', mode: 'insensitive' },
        status: { in: ['CONFIRMED', 'COMPLETED'] },
      },
      select: { id: true },
    })
    expect(tx.couponUsage.findFirst).toHaveBeenCalledWith({
      where: {
        bookingId: { not: 'b1' },
        guestEmail: { equals: 'ana@example.com', mode: 'insensitive' },
        coupon: { type: 'FIRST_BOOKING' },
        booking: {
          OR: [
            { status: { in: ['CONFIRMED', 'COMPLETED'] } },
            { status: 'PENDING', expiresAt: { gt: new Date('2026-12-21T10:00:00.000Z') } },
          ],
        },
      },
      select: { id: true },
    })
    expect(tx.booking.updateMany).toHaveBeenCalledTimes(1)
  })

  it('rejects with 409 and the first-booking message when the email already has a CONFIRMED/COMPLETED booking', async () => {
    const tx = makeTx()
    tx.booking.findFirst.mockResolvedValue({ id: 'old' })

    const err = await applyCoupon('FIRST', 'b1', 'ana@example.com', 20).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(CouponConflictError)
    expect((err as CouponConflictError).status).toBe(409)
    expect((err as CouponConflictError).message).toBe(FIRST_MESSAGE)
    expect(tx.couponUsage.create).not.toHaveBeenCalled()
    expect(tx.coupon.updateMany).not.toHaveBeenCalled()
    expect(tx.booking.update).not.toHaveBeenCalled()
  })

  it('rejects with 409 and the first-booking message when the email already redeemed a first-booking coupon on another booking', async () => {
    const tx = makeTx()
    tx.couponUsage.findFirst.mockResolvedValue({ id: 'usage-other' })

    const err = await applyCoupon('FIRST', 'b2', 'ana@example.com', 20).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(CouponConflictError)
    expect((err as CouponConflictError).status).toBe(409)
    expect((err as CouponConflictError).message).toBe(FIRST_MESSAGE)
    expect(tx.couponUsage.create).not.toHaveBeenCalled()
    expect(tx.coupon.updateMany).not.toHaveBeenCalled()
    expect(tx.booking.update).not.toHaveBeenCalled()
  })

  it('does not lock or run the first-booking checks for other coupon types', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: null, type: 'PERCENTAGE' })
    const tx = makeTx()

    await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20)

    expect(tx.$executeRaw).not.toHaveBeenCalled()
    expect(tx.booking.findFirst).not.toHaveBeenCalled()
    expect(tx.couponUsage.findFirst).not.toHaveBeenCalled()
  })

  it('still maps a duplicate use of the same booking (P2002) to 409 "Coupon already applied"', async () => {
    const tx = makeTx()
    tx.couponUsage.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }))

    const err = await applyCoupon('FIRST', 'b1', 'ana@example.com', 20).catch((e: unknown) => e)

    expect((err as CouponConflictError).message).toBe('Coupon already applied')
  })
})

const OWNER = { id: 'o1', role: 'OWNER' }
const ADMIN = { id: 'a1', role: 'ADMIN' }

describe('getCouponsPage (S26, T12 creator scope)', () => {
  it('reads one page and the stats of the visible set only (OWNER: own coupons)', async () => {
    mockDb.coupon.findMany.mockResolvedValue([{ id: 'c3' }])
    mockDb.coupon.count.mockResolvedValueOnce(25).mockResolvedValueOnce(20)
    mockDb.couponUsage.aggregate.mockResolvedValue({ _sum: { discount: 99.5 } })

    const res = await getCouponsPage(OWNER, { page: 3, pageSize: 10 })

    expect(res).toEqual({
      coupons: [{ id: 'c3' }],
      total: 25,
      page: 3,
      pageSize: 10,
      stats: { total: 25, active: 20, totalDiscount: 99.5 },
    })
    expect(mockDb.coupon.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { createdById: 'o1' },
        skip: 20,
        take: 10,
        orderBy: { createdAt: 'desc' },
      }),
    )
    expect(mockDb.coupon.count).toHaveBeenNthCalledWith(1, { where: { createdById: 'o1' } })
    expect(mockDb.coupon.count).toHaveBeenNthCalledWith(2, {
      where: { createdById: 'o1', isActive: true },
    })
    expect(mockDb.couponUsage.aggregate).toHaveBeenCalledWith({
      where: { coupon: { createdById: 'o1' } },
      _sum: { discount: true },
    })
  })

  it('ADMIN sees every coupon: no creator filter on the list nor on the stats', async () => {
    mockDb.coupon.findMany.mockResolvedValue([])
    mockDb.coupon.count.mockResolvedValue(0)
    mockDb.couponUsage.aggregate.mockResolvedValue({ _sum: { discount: null } })

    await getCouponsPage(ADMIN, { page: 1, pageSize: 10 })

    expect(mockDb.coupon.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }))
    expect(mockDb.coupon.count).toHaveBeenNthCalledWith(1, { where: {} })
    expect(mockDb.coupon.count).toHaveBeenNthCalledWith(2, { where: { isActive: true } })
    expect(mockDb.couponUsage.aggregate).toHaveBeenCalledWith({
      where: { coupon: {} },
      _sum: { discount: true },
    })
  })

  it('reports zero discount when nothing was redeemed', async () => {
    mockDb.coupon.findMany.mockResolvedValue([])
    mockDb.coupon.count.mockResolvedValue(0)
    mockDb.couponUsage.aggregate.mockResolvedValue({ _sum: { discount: null } })
    expect((await getCouponsPage(OWNER, { page: 1, pageSize: 10 })).stats.totalDiscount).toBe(0)
  })

  it('always returns totalDiscount as a plain number (RSC-serializable)', async () => {
    mockDb.coupon.findMany.mockResolvedValue([])
    mockDb.coupon.count.mockResolvedValue(0)
    // number, null, and a Decimal-like object (valueOf -> string) must all become numbers
    for (const sum of [99.5, null, { valueOf: () => '12.5' }]) {
      mockDb.couponUsage.aggregate.mockResolvedValue({ _sum: { discount: sum } })
      const { stats } = await getCouponsPage(ADMIN, { page: 1, pageSize: 10 })
      expect(typeof stats.totalDiscount).toBe('number')
    }
  })
})

describe('getCoupons (T12 creator scope)', () => {
  it('OWNER lists only the coupons they created', async () => {
    mockDb.coupon.findMany.mockResolvedValue([])
    await getCoupons(OWNER)
    expect(mockDb.coupon.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { createdById: 'o1' } }),
    )
  })

  it('ADMIN lists all coupons', async () => {
    mockDb.coupon.findMany.mockResolvedValue([])
    await getCoupons(ADMIN)
    expect(mockDb.coupon.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }))
  })
})

describe('setCouponActive (S22, T12 creator scope)', () => {
  it('writes the explicit value for the creator', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1' })
    mockDb.coupon.update.mockResolvedValue({ id: 'c1', isActive: true })

    await setCouponActive(OWNER, 'c1', true)

    expect(mockDb.coupon.findFirst).toHaveBeenCalledWith({
      where: { id: 'c1', createdById: 'o1' },
      select: { id: true },
    })
    expect(mockDb.coupon.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { isActive: true } })
  })

  it('ADMIN is not restricted to a creator', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1' })
    mockDb.coupon.update.mockResolvedValue({ id: 'c1', isActive: false })

    await setCouponActive(ADMIN, 'c1', false)

    expect(mockDb.coupon.findFirst).toHaveBeenCalledWith({ where: { id: 'c1' }, select: { id: true } })
    expect(mockDb.coupon.update).toHaveBeenCalled()
  })

  it('throws "não encontrado" and writes nothing for an unknown or foreign coupon', async () => {
    mockDb.coupon.findFirst.mockResolvedValue(null)
    await expect(setCouponActive(OWNER, 'x', true)).rejects.toThrow(/não encontrado/)
    expect(mockDb.coupon.update).not.toHaveBeenCalled()
  })
})

describe('deleteCoupon (T12 creator scope)', () => {
  it('deletes an unused coupon of the creator', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1' })
    mockDb.couponUsage.count.mockResolvedValue(0)
    mockDb.coupon.delete.mockResolvedValue({ id: 'c1' })

    await deleteCoupon(OWNER, 'c1')

    expect(mockDb.coupon.findFirst).toHaveBeenCalledWith({
      where: { id: 'c1', createdById: 'o1' },
      select: { id: true },
    })
    expect(mockDb.coupon.delete).toHaveBeenCalledWith({ where: { id: 'c1' } })
  })

  it('a foreign or unknown coupon is "não encontrado" (same as missing): usages are not even counted, nothing deleted', async () => {
    mockDb.coupon.findFirst.mockResolvedValue(null)
    await expect(deleteCoupon(OWNER, 'c1')).rejects.toThrow(/não encontrado/)
    expect(mockDb.couponUsage.count).not.toHaveBeenCalled()
    expect(mockDb.coupon.delete).not.toHaveBeenCalled()
  })

  it('refuses a coupon with usages and deletes nothing (PRESERVE)', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1' })
    mockDb.couponUsage.count.mockResolvedValue(2)
    await expect(deleteCoupon(ADMIN, 'c1')).rejects.toThrow(/utilizações/)
    expect(mockDb.coupon.delete).not.toHaveBeenCalled()
  })
})

describe('createCoupon (T12 creator)', () => {
  const input = { code: 'verao10', type: 'PERCENTAGE' as const, discountValue: 10 }

  it('stores the session user as creator', async () => {
    mockDb.coupon.findFirst.mockResolvedValue(null)
    mockDb.coupon.create.mockResolvedValue({ id: 'c9' })

    await createCoupon(OWNER, input)

    expect(mockDb.coupon.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ code: 'VERAO10', createdById: 'o1' }),
    })
  })

  it('a code that already exists (even another creator\'s) is refused and nothing is created (PRESERVE)', async () => {
    mockDb.coupon.findFirst.mockResolvedValue({ id: 'other' })
    await expect(createCoupon(OWNER, input)).rejects.toThrow(/já existe/)
    expect(mockDb.coupon.create).not.toHaveBeenCalled()
  })
})
