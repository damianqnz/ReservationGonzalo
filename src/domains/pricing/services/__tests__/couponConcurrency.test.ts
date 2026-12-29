import { applyCoupon, CouponConflictError } from '../couponService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    coupon: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}))

const mockDb = db as unknown as {
  coupon: { findFirst: jest.Mock }
  $transaction: jest.Mock
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

type Usage = { bookingId: string; guestEmail: string }
type BookingState = { status: string; expiresAt: Date | null }
type BookingFilter = {
  OR: Array<{ status: string | { in: string[] }; expiresAt?: { gt: Date } }>
}

/** Evaluates the `booking` relation filter applyCoupon sends, against stored booking state. */
function matchesBlockingBooking(state: BookingState | undefined, filter: BookingFilter): boolean {
  if (!state) return false
  return filter.OR.some((clause) => {
    const statusOk =
      typeof clause.status === 'string'
        ? state.status === clause.status
        : clause.status.in.includes(state.status)
    const expiryOk = !clause.expiresAt || (state.expiresAt !== null && state.expiresAt > clause.expiresAt.gt)
    return statusOk && expiryOk
  })
}

/**
 * In-memory Postgres stand-in. `pg_advisory_xact_lock` (through tx.$executeRaw) is a real
 * per-key mutex held until the transaction ends. Usages become visible to other
 * transactions only on commit, and every read/write yields to the event loop, so without
 * the lock two transactions both pass the first-booking check before either inserts.
 */
function makeFakeDatabase(seed: Array<Usage & BookingState> = []) {
  const bookingStates = new Map<string, BookingState>(
    seed.map((u) => [u.bookingId, { status: u.status, expiresAt: u.expiresAt }]),
  )
  const usages: Usage[] = seed.map((u) => ({ bookingId: u.bookingId, guestEmail: u.guestEmail }))
  const bookingDiscounts = new Map<string, number>()
  const lockKeys: string[] = []
  const lockQueues = new Map<string, Promise<void>>()

  mockDb.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
    const releases: Array<() => void> = []
    const staged: Usage[] = []
    const stagedDiscounts = new Map<string, number>()
    const tx = {
      $executeRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
        const key = String(values[0])
        lockKeys.push(key)
        const previous = lockQueues.get(key) ?? Promise.resolve()
        let release!: () => void
        const mine = new Promise<void>((resolve) => (release = resolve))
        lockQueues.set(key, previous.then(() => mine))
        await previous
        releases.push(release)
        return 1
      },
      booking: {
        findFirst: async () => {
          await tick()
          return null // nobody has a CONFIRMED/COMPLETED booking yet
        },
        updateMany: async ({ where, data }: { where: { id: string }; data: { discountAmount: number } }) => {
          stagedDiscounts.set(where.id, data.discountAmount)
          return { count: 1 }
        },
      },
      couponUsage: {
        findFirst: async ({
          where,
        }: {
          where: {
            bookingId: { not: string }
            guestEmail: { equals: string }
            booking: BookingFilter
          }
        }) => {
          await tick()
          return (
            usages.find(
              (u) =>
                u.bookingId !== where.bookingId.not &&
                u.guestEmail.toLowerCase() === where.guestEmail.equals.toLowerCase() &&
                matchesBlockingBooking(bookingStates.get(u.bookingId), where.booking),
            ) ?? null
          )
        },
        create: async ({ data }: { data: Usage }) => {
          await tick()
          staged.push({ bookingId: data.bookingId, guestEmail: data.guestEmail })
          return { id: `usage-${data.bookingId}` }
        },
      },
      coupon: { updateMany: async () => ({ count: 1 }) },
    }
    try {
      const out = await fn(tx)
      usages.push(...staged)
      staged.forEach((u) =>
        bookingStates.set(u.bookingId, { status: 'PENDING', expiresAt: new Date(Date.now() + 15 * 60_000) }),
      )
      stagedDiscounts.forEach((v, k) => bookingDiscounts.set(k, v))
      return out
    } finally {
      releases.forEach((release) => release())
    }
  })

  return { usages, bookingDiscounts, lockKeys }
}

beforeEach(() => {
  jest.resetAllMocks()
  mockDb.coupon.findFirst.mockResolvedValue({ id: 'c1', maxUses: null, type: 'FIRST_BOOKING' })
})

describe('applyCoupon — FIRST_BOOKING race across bookings of the same email (S5 follow-up)', () => {
  it('lets only one of two simultaneous redemptions for the same email win, and leaves the loser untouched', async () => {
    const { usages, bookingDiscounts } = makeFakeDatabase()

    const results = await Promise.allSettled([
      applyCoupon('FIRST', 'b1', 'ana@example.com', 20),
      applyCoupon('FIRST', 'b2', 'ana@example.com', 20),
    ])

    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(rejected[0].reason).toBeInstanceOf(CouponConflictError)
    expect(rejected[0].reason.status).toBe(409)
    expect(rejected[0].reason.message).toBe('Este cupão é apenas para a primeira reserva.')
    expect(usages).toHaveLength(1)
    expect(bookingDiscounts.size).toBe(1)
  })

  it('treats the same email in a different letter case as the same guest', async () => {
    const { usages, lockKeys } = makeFakeDatabase()

    const results = await Promise.allSettled([
      applyCoupon('FIRST', 'b1', 'Ana@Example.com', 20),
      applyCoupon('FIRST', 'b2', 'ana@EXAMPLE.com', 20),
    ])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(usages).toHaveLength(1)
    expect(new Set(lockKeys)).toEqual(new Set(['coupon-first-booking:ana@example.com']))
  })

  it('does not serialise or reject redemptions for different emails', async () => {
    const { usages, lockKeys } = makeFakeDatabase()

    const results = await Promise.allSettled([
      applyCoupon('FIRST', 'b1', 'ana@example.com', 20),
      applyCoupon('FIRST', 'b2', 'rui@example.com', 20),
    ])

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true)
    expect(usages.map((u) => u.bookingId).sort()).toEqual(['b1', 'b2'])
    expect(new Set(lockKeys).size).toBe(2)
  })
})

describe('applyCoupon — which earlier FIRST_BOOKING usages block a new redemption', () => {
  const past = new Date(Date.now() - 60_000)
  const future = new Date(Date.now() + 10 * 60_000)

  async function redeemAgainstSeed(seed: BookingState) {
    const { usages } = makeFakeDatabase([{ bookingId: 'old', guestEmail: 'ana@example.com', ...seed }])
    const result = await applyCoupon('FIRST', 'new', 'ana@example.com', 20).then(
      () => 'applied' as const,
      (e: unknown) => e,
    )
    return { result, usages }
  }

  it.each([
    ['CONFIRMED', { status: 'CONFIRMED', expiresAt: null }],
    ['COMPLETED', { status: 'COMPLETED', expiresAt: null }],
    ['PENDING with a live hold', { status: 'PENDING', expiresAt: future }],
  ])('is blocked by a usage on a %s booking', async (_label, seed) => {
    const { result, usages } = await redeemAgainstSeed(seed)

    expect(result).toBeInstanceOf(CouponConflictError)
    expect((result as CouponConflictError).status).toBe(409)
    expect((result as CouponConflictError).message).toBe('Este cupão é apenas para a primeira reserva.')
    expect(usages.map((u) => u.bookingId)).toEqual(['old'])
  })

  it.each([
    ['PENDING with an expired hold', { status: 'PENDING', expiresAt: past }],
    ['PENDING without a hold date', { status: 'PENDING', expiresAt: null }],
    ['CANCELLED', { status: 'CANCELLED', expiresAt: future }],
  ])('is not blocked by a usage on a %s booking', async (_label, seed) => {
    const { result, usages } = await redeemAgainstSeed(seed)

    expect(result).toBe('applied')
    expect(usages.map((u) => u.bookingId).sort()).toEqual(['new', 'old'])
  })
})
