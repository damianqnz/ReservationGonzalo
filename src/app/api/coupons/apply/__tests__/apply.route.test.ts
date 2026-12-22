import { NextRequest } from 'next/server'
import { POST } from '../route'
import { db } from '@/shared/lib/db'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { validateCoupon, applyCoupon, revokeCouponUsage, CouponConflictError } from '@/domains/pricing/services/couponService'
import { updatePaymentIntentAmount } from '@/domains/payment/services/paymentService'
import { BelowMinimumAmountError, PaymentInProgressError } from '@/domains/payment/errors'

jest.mock('@/shared/lib/db', () => ({ db: { booking: { findUnique: jest.fn() } } }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/domains/pricing/services/couponService', () => ({
  ...jest.requireActual('@/domains/pricing/services/couponService'),
  validateCoupon: jest.fn(),
  applyCoupon: jest.fn(),
  revokeCouponUsage: jest.fn(),
}))
jest.mock('@/domains/payment/services/paymentService', () => ({ updatePaymentIntentAmount: jest.fn() }))

const mockDb = db as unknown as { booking: { findUnique: jest.Mock } }
const mockValidate = validateCoupon as jest.Mock
const mockApply = applyCoupon as jest.Mock
const mockUpdatePi = updatePaymentIntentAmount as jest.Mock
const mockRevoke = revokeCouponUsage as jest.Mock

const BOOKING_ID = 'clh3am9z40000abcdefghijkl' // valid cuid

function post(body: unknown = { code: 'SAVE10', bookingId: BOOKING_ID }) {
  return POST(
    new NextRequest('http://localhost/api/coupons/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  ;(checkRateLimit as jest.Mock).mockReturnValue(true)
  mockDb.booking.findUnique.mockResolvedValue({
    status: 'PENDING',
    guestEmail: 'ana@example.com',
    paymentIntentId: 'pi_1',
  })
  mockValidate.mockResolvedValue({ valid: true, couponId: 'c1', discount: 20, finalPrice: 80, description: '10% off' })
  mockApply.mockResolvedValue({ id: 'usage-1' })
  mockUpdatePi.mockResolvedValue(undefined)
  mockRevoke.mockResolvedValue(undefined)
})

describe('POST /api/coupons/apply', () => {
  it('applies the coupon and moves the PaymentIntent to the final price (total − discount)', async () => {
    const res = await post()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      data: { success: true, discount: 20, finalPrice: 80, description: '10% off' },
      error: null,
    })
    expect(mockApply).toHaveBeenCalledWith('SAVE10', BOOKING_ID, 'ana@example.com', 20)
    expect(mockUpdatePi).toHaveBeenCalledWith('pi_1', 80)
  })

  it('does not touch Stripe when the booking has no PaymentIntent yet', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ status: 'PENDING', guestEmail: 'a@b.c', paymentIntentId: null })
    const res = await post()
    expect(res.status).toBe(200)
    expect(mockUpdatePi).not.toHaveBeenCalled()
  })

  it('returns 409 "Coupon already applied" for a duplicate use on the same booking', async () => {
    mockApply.mockRejectedValue(new CouponConflictError('Coupon already applied'))
    const res = await post()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ data: null, error: 'Coupon already applied', code: 'COUPON_CONFLICT' })
    expect(mockUpdatePi).not.toHaveBeenCalled()
  })

  it('returns 409 when the coupon reached its limit between validation and redemption', async () => {
    mockApply.mockRejectedValue(new CouponConflictError('Este cupão já atingiu o limite de utilizações.'))
    const res = await post()
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.error).toMatch(/limite/)
    expect(body.code).toBe('COUPON_CONFLICT')
    expect(mockUpdatePi).not.toHaveBeenCalled()
  })

  it('fails with 502 when the PaymentIntent cannot be updated, so the guest is never charged the stale amount', async () => {
    mockUpdatePi.mockRejectedValue(new Error('stripe down'))
    const res = await post()
    expect(res.status).toBe(502)
    const body = await res.json()
    expect(body.data).toBeNull()
    expect(typeof body.error).toBe('string')
  })

  it('answers 409 PAYMENT_IN_PROGRESS (not 502) when the PaymentIntent already succeeded or is processing, rolling the redemption back (L13 R3-004, L14 R4-003)', async () => {
    mockUpdatePi.mockRejectedValue(new PaymentInProgressError())
    const res = await post()
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      data: null,
      error: 'Payment already in progress or completed',
      code: 'PAYMENT_IN_PROGRESS',
    })
    expect(mockRevoke).toHaveBeenCalledWith(BOOKING_ID)
  })

  it('rolls the redemption back when the PaymentIntent update fails, so no coupon stays recorded against a stale PaymentIntent', async () => {
    mockUpdatePi.mockRejectedValue(new Error('stripe down'))
    await post()
    expect(mockRevoke).toHaveBeenCalledTimes(1)
    expect(mockRevoke).toHaveBeenCalledWith(BOOKING_ID)
    // recorded first, then the PaymentIntent is moved, then the failure rolls it back
    expect(mockApply.mock.invocationCallOrder[0]).toBeLessThan(mockUpdatePi.mock.invocationCallOrder[0])
    expect(mockUpdatePi.mock.invocationCallOrder[0]).toBeLessThan(mockRevoke.mock.invocationCallOrder[0])
  })

  it('still answers 502 when the rollback itself fails', async () => {
    mockUpdatePi.mockRejectedValue(new Error('stripe down'))
    mockRevoke.mockRejectedValue(new Error('db down'))
    const res = await post()
    expect(res.status).toBe(502)
    expect((await res.json()).data).toBeNull()
  })

  it('does not roll back when the PaymentIntent update succeeds', async () => {
    await post()
    expect(mockRevoke).not.toHaveBeenCalled()
  })

  it('answers 400 with the BELOW_MINIMUM code (not 502) and rolls back when Stripe-side validation rejects a sub-minimum amount', async () => {
    mockUpdatePi.mockRejectedValue(new BelowMinimumAmountError())
    const res = await post()
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body).toEqual({ data: null, error: expect.stringMatching(/0\.50/), code: 'BELOW_MINIMUM' })
    expect(mockRevoke).toHaveBeenCalledWith(BOOKING_ID)
  })

  it('rejects a sub-minimum coupon with 400 + BELOW_MINIMUM before anything is recorded or the PaymentIntent is touched', async () => {
    mockValidate.mockResolvedValue({
      valid: false,
      error: 'The amount to pay is below the minimum of €0.50.',
      code: 'BELOW_MINIMUM',
    })
    const res = await post()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      data: null,
      error: 'The amount to pay is below the minimum of €0.50.',
      code: 'BELOW_MINIMUM',
    })
    expect(mockApply).not.toHaveBeenCalled()
    expect(mockUpdatePi).not.toHaveBeenCalled()
    expect(mockRevoke).not.toHaveBeenCalled()
  })

  it('returns 500 with a generic message on unexpected errors', async () => {
    mockApply.mockRejectedValue(new Error('db down'))
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'An unexpected error occurred.' })
  })

  it('returns 400 for an invalid coupon without applying anything', async () => {
    mockValidate.mockResolvedValue({ valid: false, error: 'Código inválido ou expirado.' })
    const res = await post()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ data: null, error: 'Código inválido ou expirado.' })
    expect(mockApply).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown booking and 409 for a non-pending one', async () => {
    mockDb.booking.findUnique.mockResolvedValueOnce(null)
    expect((await post()).status).toBe(404)
    mockDb.booking.findUnique.mockResolvedValueOnce({ status: 'CONFIRMED', guestEmail: 'a@b.c', paymentIntentId: null })
    expect((await post()).status).toBe(409)
    expect(mockApply).not.toHaveBeenCalled()
  })

  it('returns 400 for an invalid body and 429 when rate limited', async () => {
    expect((await post({ code: '' })).status).toBe(400)
    ;(checkRateLimit as jest.Mock).mockReturnValue(false)
    expect((await post()).status).toBe(429)
  })
})
