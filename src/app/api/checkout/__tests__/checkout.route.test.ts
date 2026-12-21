import { NextRequest } from 'next/server'
import { POST } from '../route'
import { db } from '@/shared/lib/db'
import { createCheckoutSession } from '@/domains/payment/services/paymentService'
import { checkRateLimit } from '@/shared/lib/rateLimiter'

jest.mock('@/shared/lib/db', () => ({
  db: {
    siteSetting: { findUnique: jest.fn() },
    booking: { update: jest.fn() },
  },
}))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/domains/payment/services/paymentService', () => ({ createCheckoutSession: jest.fn() }))

const mockDb = db as unknown as {
  siteSetting: { findUnique: jest.Mock }
  booking: { update: jest.Mock }
}
const mockSession = createCheckoutSession as jest.Mock
const mockLimit = checkRateLimit as jest.Mock

const BOOKING_ID = 'clh3am9z40000abcdefghijkl' // valid cuid
function post(headers: Record<string, string> = {}) {
  return POST(
    new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        bookingId: BOOKING_ID,
        successUrl: 'http://localhost/ok',
        cancelUrl: 'http://localhost/cancel',
      }),
    }),
  )
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockLimit.mockResolvedValue(true)
})

describe('POST /api/checkout rate limit (S16)', () => {
  it('limits 3 requests / 10 min keyed by the last x-forwarded-for hop, not the spoofable first', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue(null)
    mockSession.mockResolvedValue({ clientSecret: 'cs', paymentIntentId: 'pi_1' })
    await post({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })
    expect(mockLimit).toHaveBeenCalledWith('checkout:203.0.113.7', 3, 10 * 60 * 1000)
  })

  it('answers 429 when limited, without reading settings, charging or updating the booking', async () => {
    mockLimit.mockResolvedValue(false)
    const res = await post()
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ data: null, error: 'Too many requests. Please try again later.' })
    expect(mockDb.siteSetting.findUnique).not.toHaveBeenCalled()
    expect(mockSession).not.toHaveBeenCalled()
    expect(mockDb.booking.update).not.toHaveBeenCalled()
  })
})

describe('POST /api/checkout during maintenance (S11)', () => {
  it('refuses with 503 and a clear message, without touching Stripe or the booking', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue({ value: { enabled: true } })
    const res = await post()
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.data).toBeNull()
    expect(body.error).toMatch(/maintenance/i)
    expect(mockSession).not.toHaveBeenCalled()
    expect(mockDb.booking.update).not.toHaveBeenCalled()
  })

  it('still creates the payment session when maintenance is off', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue(null)
    mockSession.mockResolvedValue({ clientSecret: 'cs', paymentIntentId: 'pi_1' })
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { clientSecret: 'cs', paymentIntentId: 'pi_1' }, error: null })
    expect(mockDb.booking.update).toHaveBeenCalledWith({ where: { id: BOOKING_ID }, data: { paymentIntentId: 'pi_1' } })
  })

  it('fails with 500 (not silently open) if the setting cannot be read', async () => {
    mockDb.siteSetting.findUnique.mockRejectedValue(new Error('db down'))
    const res = await post()
    expect(res.status).toBe(500)
    expect(mockSession).not.toHaveBeenCalled()
  })
})
