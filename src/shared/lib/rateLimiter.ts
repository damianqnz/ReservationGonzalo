import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

/**
 * DB-backed fixed-window rate limiter, shared by every public endpoint.
 * State lives in `rate_limit_buckets`, so it holds across serverless instances.
 *
 * Usage (always `await`):
 *   if (!(await checkRateLimit(`reservations:${getClientIp(req)}`, 10, 15 * 60 * 1000))) {
 *     return NextResponse.json({ data: null, error: 'Too many requests.' }, { status: 429 })
 *   }
 */

interface BucketRow {
  count: number
  resetAt: Date
}

/**
 * Registers one hit for `key` and reports whether it is within the limit.
 * The increment is a single atomic upsert: a bucket whose window ended restarts at 1,
 * otherwise its count goes up by one. `resetAt` is stored in UTC (`timestamp(3)` column).
 *
 * Fails OPEN: if the database call fails the request is allowed and the error logged,
 * so a limiter outage never takes the public site down.
 *
 * @param key      Unique identifier, e.g. `reservations:203.0.113.7` or `geocode:<userId>`
 * @param limit    Maximum hits allowed within the window
 * @param windowMs Window length in milliseconds
 * @returns true if the request is allowed, false if the limit is exceeded
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  try {
    const rows = await db.$queryRaw<BucketRow[]>`
      INSERT INTO "rate_limit_buckets" ("key", "count", "resetAt")
      VALUES (
        ${key},
        1,
        (now() AT TIME ZONE 'UTC') + ${windowMs}::int * interval '1 millisecond'
      )
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN "rate_limit_buckets"."resetAt" < (now() AT TIME ZONE 'UTC') THEN 1
          ELSE "rate_limit_buckets"."count" + 1
        END,
        "resetAt" = CASE
          WHEN "rate_limit_buckets"."resetAt" < (now() AT TIME ZONE 'UTC')
            THEN (now() AT TIME ZONE 'UTC') + ${windowMs}::int * interval '1 millisecond'
          ELSE "rate_limit_buckets"."resetAt"
        END
      RETURNING "count", "resetAt"
    `
    if (rows.length === 0) throw new Error('rate limit upsert returned no row')
    return rows[0].count <= limit
  } catch (error) {
    logError('rateLimiter', error)
    return true
  }
}

/**
 * Deletes buckets whose window already ended. Meant for a cron job; expired
 * buckets are harmless to correctness (the next hit restarts them) but accumulate.
 * @returns number of buckets deleted
 */
export async function cleanupExpiredRateLimits(): Promise<number> {
  const { count } = await db.rateLimitBucket.deleteMany({
    where: { resetAt: { lt: new Date() } },
  })
  return count
}
