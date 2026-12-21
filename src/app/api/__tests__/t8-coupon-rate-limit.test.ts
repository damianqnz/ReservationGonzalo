import { NextRequest } from 'next/server'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { POST as apply } from '@/app/api/coupons/apply/route'
import { POST as validate } from '@/app/api/coupons/validate/route'

jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { booking: { findUnique: jest.fn(async () => null) } } }))
jest.mock('@/domains/pricing/services/couponService', () => ({
  validateCoupon: jest.fn(),
  applyCoupon: jest.fn(),
  CouponConflictError: class extends Error {},
}))
jest.mock('@/domains/payment/services/paymentService', () => ({ updatePaymentIntentAmount: jest.fn() }))

const mockLimit = checkRateLimit as jest.Mock
const BOOKING_ID = 'cmabcdefghijklmnopqrstuvw'

const post = (url: string) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'x-forwarded-for': '9.9.9.9, 203.0.113.7' },
    body: JSON.stringify({ code: 'SAVE10', bookingId: BOOKING_ID }),
  })

beforeEach(() => mockLimit.mockReset())

describe.each([
  ['apply', apply, '/api/coupons/apply', 'coupons-apply'],
  ['validate', validate, '/api/coupons/validate', 'coupons-validate'],
])('POST /api/coupons/%s rate limit (T6)', (_name, handler, url, prefix) => {
  it('answers 429 when the shared async limiter rejects the call', async () => {
    mockLimit.mockResolvedValue(false)
    const res = await handler(post(url))
    expect(res.status).toBe(429)
    expect((await res.json()).data).toBeNull()
  })

  it('lets the request through when the limiter allows it (booking lookup → 404)', async () => {
    mockLimit.mockResolvedValue(true)
    expect((await handler(post(url))).status).toBe(404)
  })

  it('keys the limit by the trusted client IP (last forwarded hop), 5 per 10 minutes', async () => {
    mockLimit.mockResolvedValue(true)
    await handler(post(url))
    expect(mockLimit).toHaveBeenCalledWith(`${prefix}:203.0.113.7`, 5, 10 * 60 * 1000)
  })
})
