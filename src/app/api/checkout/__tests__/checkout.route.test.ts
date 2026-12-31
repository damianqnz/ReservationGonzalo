import { NextRequest } from 'next/server'
import { maxDuration, POST } from '../route'
import { db } from '@/shared/lib/db'
import { createCheckoutSession, TermsRequiredError } from '@/domains/payment/services/paymentService'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { PaymentInProgressError, BelowMinimumAmountError } from '@/domains/payment/errors'

jest.mock('@/shared/lib/db', () => ({
  db: {
    siteSetting: { findUnique: jest.fn() },
    booking: { update: jest.fn() },
  },
}))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/domains/payment/services/paymentService', () => ({
  createCheckoutSession: jest.fn(),
  // The real class lives in paymentService (which pulls Stripe); the route only needs instanceof + code
  TermsRequiredError: class TermsRequiredError extends Error {
    readonly code = 'TERMS_REQUIRED'
    constructor() {
      super('You must accept the terms and conditions to confirm this booking.')
    }
  },
}))

const mockDb = db as unknown as {
  siteSetting: { findUnique: jest.Mock }
  booking: { update: jest.Mock }
}
const mockSession = createCheckoutSession as jest.Mock
const mockLimit = checkRateLimit as jest.Mock

const BOOKING_ID = 'clh3am9z40000abcdefghijkl' // valid cuid
function post(headers: Record<string, string> = {}, extra: Record<string, unknown> = {}) {
  return POST(
    new NextRequest('http://localhost/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        bookingId: BOOKING_ID,
        successUrl: 'http://localhost/ok',
        cancelUrl: 'http://localhost/cancel',
        ...extra,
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
    // the payment service already persists the PaymentIntent id: the route must not write it again
    expect(mockDb.booking.update).not.toHaveBeenCalled()
  })

  it('fails with 500 (not silently open) if the setting cannot be read', async () => {
    mockDb.siteSetting.findUnique.mockRejectedValue(new Error('db down'))
    const res = await post()
    expect(res.status).toBe(500)
    expect(mockSession).not.toHaveBeenCalled()
  })
})

describe('POST /api/checkout payment-state outcomes', () => {
  beforeEach(() => {
    mockDb.siteSetting.findUnique.mockResolvedValue(null)
  })

  it('answers 409 {data:null,error} when a PaymentIntent already succeeded or is processing, without writing', async () => {
    mockSession.mockRejectedValue(new PaymentInProgressError())
    const res = await post()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      data: null,
      error: 'Payment already in progress or completed',
      code: 'PAYMENT_IN_PROGRESS',
    })
    expect(mockDb.booking.update).not.toHaveBeenCalled()
  })

  it('answers 400 with the minimum-amount message when the final price is below €0.50', async () => {
    mockSession.mockRejectedValue(new BelowMinimumAmountError())
    const res = await post()
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.data).toBeNull()
    expect(body.error).toMatch(/0\.50/)
    expect(body.code).toBe('BELOW_MINIMUM')
  })

  it('a free booking answers 200 confirmedWithoutPayment, with no confirmationCode and no guest-access cookie (R1-001)', async () => {
    mockSession.mockResolvedValue({ confirmedWithoutPayment: true, bookingId: BOOKING_ID, confirmationCode: 'RG-ABC123' })

    const res = await post()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      data: { confirmedWithoutPayment: true, bookingId: BOOKING_ID },
      error: null,
    })
    // the caller provided only a bookingId: no proof (code) and no session may leak
    expect(res.headers.get('set-cookie')).toBeNull()
    // the booking itself is still confirmed server-side by the payment service
    expect(mockSession).toHaveBeenCalledWith(BOOKING_ID, 'http://localhost/ok', 'http://localhost/cancel', false)
  })

  it('keeps answering 400 for an unknown or non-PENDING booking (preserved)', async () => {
    mockSession.mockRejectedValue(new Error('Booking not found'))
    expect((await post()).status).toBe(400)
  })

  it('keeps answering 500 for an unexpected failure (preserved)', async () => {
    mockSession.mockRejectedValue(new Error('stripe down'))
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Failed to create payment session.' })
  })
})

describe('POST /api/checkout terms for a free booking (T12 decision 4)', () => {
  beforeEach(() => {
    mockDb.siteSetting.findUnique.mockResolvedValue(null)
  })

  it('a free booking without termsAccepted answers 400 TERMS_REQUIRED and the route changes nothing', async () => {
    mockSession.mockRejectedValue(new TermsRequiredError())

    const res = await post()

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body).toEqual({
      data: null,
      error: 'You must accept the terms and conditions to confirm this booking.',
      code: 'TERMS_REQUIRED',
    })
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(mockDb.booking.update).not.toHaveBeenCalled()
    expect(mockSession).toHaveBeenCalledWith(BOOKING_ID, 'http://localhost/ok', 'http://localhost/cancel', false)
  })

  it('termsAccepted:true is forwarded to the payment service, which then confirms the free booking', async () => {
    mockSession.mockResolvedValue({ confirmedWithoutPayment: true, bookingId: BOOKING_ID, confirmationCode: 'RG-ABC123' })

    const res = await post({}, { termsAccepted: true })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { confirmedWithoutPayment: true, bookingId: BOOKING_ID }, error: null })
    expect(mockSession).toHaveBeenCalledWith(BOOKING_ID, 'http://localhost/ok', 'http://localhost/cancel', true)
  })

  it.each([['"yes"', 'yes'], ['1', 1], ['null', null]])(
    'a non-boolean termsAccepted (%s) is a 400 validation error and nothing is called',
    async (_label, value) => {
      const res = await post({}, { termsAccepted: value })
      expect(res.status).toBe(400)
      expect((await res.json()).data).toBeNull()
      expect(mockSession).not.toHaveBeenCalled()
    },
  )

  it('a paid booking is unchanged: no terms needed, clientSecret returned (PRESERVE)', async () => {
    mockSession.mockResolvedValue({ clientSecret: 'cs', paymentIntentId: 'pi_1' })
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { clientSecret: 'cs', paymentIntentId: 'pi_1' }, error: null })
  })
})

describe('POST /api/checkout duration', () => {
  it('allows time for the invoicing run that follows a free confirmation', () => {
    expect(maxDuration).toBe(150)
  })
})
