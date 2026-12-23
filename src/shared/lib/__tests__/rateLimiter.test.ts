import { checkRateLimit, cleanupExpiredRateLimits } from '@/shared/lib/rateLimiter'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => ({
  db: {
    $queryRaw: jest.fn(),
    rateLimitBucket: { deleteMany: jest.fn() },
  },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockDb = db as unknown as {
  $queryRaw: jest.Mock
  rateLimitBucket: { deleteMany: jest.Mock }
}

/** The bucket row the atomic upsert returns after this hit. */
const bucket = (count: number) => [{ count, resetAt: new Date(Date.now() + 60_000) }]

beforeEach(() => {
  jest.resetAllMocks()
})

describe('checkRateLimit', () => {
  it('allows the first hit of a window', async () => {
    mockDb.$queryRaw.mockResolvedValue(bucket(1))
    await expect(checkRateLimit('k', 3, 1000)).resolves.toBe(true)
  })

  it('allows hits up to and including the limit', async () => {
    mockDb.$queryRaw.mockResolvedValue(bucket(3))
    await expect(checkRateLimit('k', 3, 1000)).resolves.toBe(true)
  })

  it('denies the hit that exceeds the limit', async () => {
    mockDb.$queryRaw.mockResolvedValue(bucket(4))
    await expect(checkRateLimit('k', 3, 1000)).resolves.toBe(false)
  })

  it('does one atomic statement carrying the key and window as bound parameters', async () => {
    mockDb.$queryRaw.mockResolvedValue(bucket(1))
    await checkRateLimit('reservations:203.0.113.7', 10, 900_000)

    expect(mockDb.$queryRaw).toHaveBeenCalledTimes(1)
    const [strings, ...values] = mockDb.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]]
    const sql = strings.join('?')
    expect(sql).toMatch(/INSERT INTO\s+"?rate_limit_buckets"?/i)
    expect(sql).toMatch(/ON CONFLICT\s*\("?key"?\)\s*DO UPDATE/i)
    expect(sql).toMatch(/RETURNING/i)
    expect(values).toContain('reservations:203.0.113.7')
    expect(values).toContain(900_000)
    // the key is never concatenated into the SQL text
    expect(sql).not.toContain('203.0.113.7')
  })

  it('fails open and logs through logError when the database call fails', async () => {
    const failure = new Error('db down')
    mockDb.$queryRaw.mockRejectedValue(failure)

    await expect(checkRateLimit('k', 1, 1000)).resolves.toBe(true)
    expect(logError).toHaveBeenCalledWith('rateLimiter', failure)
  })

  it('fails open when the statement returns no row', async () => {
    mockDb.$queryRaw.mockResolvedValue([])
    await expect(checkRateLimit('k', 1, 1000)).resolves.toBe(true)
    expect(logError).toHaveBeenCalledWith('rateLimiter', expect.anything())
  })
})

describe('cleanupExpiredRateLimits', () => {
  it('deletes only buckets whose window already ended and reports how many', async () => {
    mockDb.rateLimitBucket.deleteMany.mockResolvedValue({ count: 7 })
    const before = Date.now()

    await expect(cleanupExpiredRateLimits()).resolves.toBe(7)

    const { where } = mockDb.rateLimitBucket.deleteMany.mock.calls[0][0] as {
      where: { resetAt: { lt: Date } }
    }
    expect(where.resetAt.lt.getTime()).toBeGreaterThanOrEqual(before)
    expect(where.resetAt.lt.getTime()).toBeLessThanOrEqual(Date.now())
  })
})
