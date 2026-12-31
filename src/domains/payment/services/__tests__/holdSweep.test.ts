import { releaseAbandonedHolds } from '../paymentService'
import { db } from '@/shared/lib/db'
import { cancelPendingReservation } from '@/domains/booking/services/reservationService'
import { releaseCouponUsage, validateCoupon } from '@/domains/pricing/services/couponService'

const mockStripe = { paymentIntents: { retrieve: jest.fn(), cancel: jest.fn() } }
jest.mock('stripe', () => jest.fn())
jest.mock('@/domains/invoicing/services/invoiceJobService', () => ({ createInvoiceJob: jest.fn() }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({
  markConfirmationOwed: jest.fn(),
  queueBookingConfirmation: jest.fn(),
  sendAccessIfDue: jest.fn(),
  sendBookingConfirmation: jest.fn(),
}))
jest.mock('@/shared/lib/db', () => ({
  db: { booking: { findMany: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn() }, $transaction: jest.fn() },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/domains/booking/services/reservationService', () => ({ cancelPendingReservation: jest.fn() }))
jest.mock('@/domains/pricing/services/couponService', () => ({
  ...jest.requireActual('@/domains/pricing/services/couponService'),
  releaseCouponUsage: jest.fn(),
}))
jest.mock('@/domains/notification/services/notificationService', () => ({}))
jest.mock('@/domains/notification/services/emailService', () => ({ EMAIL_BOOKING_SELECT: {} }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))

const mockDb = db as unknown as {
  booking: { findMany: jest.Mock; findUnique: jest.Mock; updateMany: jest.Mock }
  $transaction: jest.Mock
}
const mockCancel = cancelPendingReservation as jest.Mock
const tx = {}
const NOW = new Date('2027-01-10T12:00:00Z')

beforeEach(() => {
  jest.resetAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  ;(jest.requireMock('stripe') as jest.Mock).mockImplementation(() => mockStripe)
  mockDb.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx))
  mockDb.booking.updateMany.mockResolvedValue({ count: 1 })
  mockDb.booking.findMany.mockResolvedValue([{ id: 'b1', paymentIntentId: 'pi_1' }])
  mockCancel.mockResolvedValue(true)
})

describe('releaseAbandonedHolds (S2, S7)', () => {
  it('selects only unpaid online holds past the grace period, in a bounded batch', async () => {
    mockDb.booking.findMany.mockResolvedValue([])
    await releaseAbandonedHolds(NOW)
    expect(mockDb.booking.findMany).toHaveBeenCalledWith({
      where: {
        status: 'PENDING', paymentStatus: { in: ['UNPAID', 'REFUNDED'] }, source: 'WEBSITE',
        expiresAt: { lt: new Date('2027-01-10T11:45:00Z') },
      },
      orderBy: { updatedAt: 'asc' },
      take: 20,
      select: { id: true, paymentIntentId: true },
    })
  })

  it.each(['requires_payment_method', 'requires_confirmation', 'requires_action'])(
    'cancels a %s PaymentIntent in Stripe first, then releases booking and coupon',
    async (status) => {
      const order: string[] = []
      mockStripe.paymentIntents.retrieve.mockResolvedValue({ status })
      mockStripe.paymentIntents.cancel.mockImplementation(async () => (order.push('stripe'), { status: 'canceled' }))
      mockCancel.mockImplementation(async () => (order.push('booking'), true))

      expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 1, kept: 0, failed: 0, missing: 0 })
      expect(order).toEqual(['stripe', 'booking'])
      expect(mockCancel).toHaveBeenCalledWith(tx, 'b1', expect.objectContaining({ paymentIntentId: 'pi_1', paymentStatus: { in: ['UNPAID', 'REFUNDED'] } }))
      expect(releaseCouponUsage).toHaveBeenCalledWith(tx, 'b1')
    },
  )

  it('releases a canceled PaymentIntent, and a hold without one, without cancelling in Stripe', async () => {
    mockDb.booking.findMany.mockResolvedValue([{ id: 'b1', paymentIntentId: 'pi_1' }, { id: 'b2', paymentIntentId: null }])
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'canceled' })
    expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 2, kept: 0, failed: 0, missing: 0 })
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['refunded', { status: 'succeeded', latest_charge: { refunded: true } }, 0],
    ['canceled', { status: 'canceled' }, 0],
    ['still payable', { status: 'requires_payment_method' }, 1],
  ])('releases a hold recorded as refunded once Stripe shows its intent %s', async (_label, intent, cancels) => {
    mockDb.booking.findMany.mockResolvedValue([{ id: 'b1', paymentIntentId: 'pi_1' }])
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent)
    mockStripe.paymentIntents.cancel.mockResolvedValue({ status: 'canceled' })
    mockDb.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn({ booking: { updateMany: jest.fn() } }))
    expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 1, kept: 0, failed: 0, missing: 0 })
    expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledTimes(1)
    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledTimes(cancels)
  })

  it.each(['processing'])('keeps a %s payment', async (status) => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status })
    expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 0, kept: 1, failed: 0, missing: 0 })
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
    expect(mockCancel).not.toHaveBeenCalled()
  })

  it.each(['retrieve', 'cancel'] as const)('leaves the booking untouched when Stripe %s fails, and goes on', async (call) => {
    mockDb.booking.findMany.mockResolvedValue([{ id: 'b1', paymentIntentId: 'pi_1' }, { id: 'b2', paymentIntentId: null }])
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'requires_payment_method' })
    mockStripe.paymentIntents[call].mockRejectedValue(new Error('stripe down'))

    expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 1, kept: 0, failed: 1, missing: 0 })
    expect(mockCancel).toHaveBeenCalledTimes(1)
    expect(mockCancel.mock.calls[0][1]).toBe('b2')
  })

  it('keeps a hold Stripe does not know (wrong key?) and counts it apart from failures', async () => {
    mockStripe.paymentIntents.retrieve.mockRejectedValue(Object.assign(new Error('No such payment_intent'), { code: 'resource_missing' }))
    expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 0, kept: 0, failed: 0, missing: 1 })
    expect(mockCancel).not.toHaveBeenCalled()
  })

  it('starts no hold once the caller’s deadline has passed', async () => {
    expect(await releaseAbandonedHolds(NOW, Date.now())).toEqual({ released: 0, kept: 0, failed: 0, missing: 0 })
    expect(mockStripe.paymentIntents.retrieve).not.toHaveBeenCalled()
  })

  it('does not count or touch the coupon of a booking another run already moved', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'canceled' })
    mockCancel.mockResolvedValue(false)
    expect(await releaseAbandonedHolds(NOW)).toEqual({ released: 0, kept: 0, failed: 0, missing: 0 })
    expect(releaseCouponUsage).not.toHaveBeenCalled()
  })
})

describe('validateCoupon on an expired hold (S3)', () => {
  it('refuses it, so no coupon is redeemed on an abandoned booking', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ status: 'PENDING', expiresAt: new Date(Date.now() - 1000), couponUsage: null })
    expect(await validateCoupon('SAVE', 'b1', 'a@a.com')).toEqual({ valid: false, error: 'Reserva não está pendente.' })
  })
})
