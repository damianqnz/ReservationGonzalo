import { applyCoupon, validateCoupon, CouponConflictError } from '../couponService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn(), findFirst: jest.fn() },
    coupon: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; findFirst: jest.Mock }
  coupon: { findFirst: jest.Mock }
  $transaction: jest.Mock
}

function makeTx(overrides: Record<string, jest.Mock> = {}) {
  const tx = {
    couponUsage: { create: jest.fn().mockResolvedValue({ id: 'usage-1' }) },
    coupon: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    booking: { update: jest.fn().mockResolvedValue({}) },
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
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: 'b1' },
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
    const tx = makeTx({ coupon: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } as never })

    const err = await applyCoupon('SAVE10', 'b1', 'ana@example.com', 20).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(CouponConflictError)
    expect((err as CouponConflictError).status).toBe(409)
    expect((err as CouponConflictError).message).toMatch(/limite/)
    expect(tx.booking.update).not.toHaveBeenCalled()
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
    expect(tx.booking.update).not.toHaveBeenCalled()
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
        booking: { update: async () => ({}) },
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
