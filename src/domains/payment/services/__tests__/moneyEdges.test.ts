import type Stripe from 'stripe'
import { processStripeEvent, releaseAbandonedHolds } from '../paymentService'
import { voidPaymentForCancellation } from '../paymentIntentService'
import { PaymentInProgressError, PaymentMismatchError, PaymentUnverifiedError } from '../../errors'
import {
  sendNewBookingNotificationToOwner,
  sendUnexpectedPaymentToOwner,
} from '@/domains/notification/services/emailService'

const mockStripe = { paymentIntents: { retrieve: jest.fn(), cancel: jest.fn() } }
jest.mock('@/domains/invoicing/services/invoiceCancellationService', () => ({ syncInvoiceWithBooking: jest.fn() }))
jest.mock('stripe', () => jest.fn())
jest.mock('@/domains/invoicing/services/invoiceJobService', () => ({ createInvoiceJob: jest.fn() }))
import { sendBookingConfirmation } from '@/domains/notification/services/guestMessageService'

jest.mock('@/domains/notification/services/guestMessageService', () => ({
  markConfirmationOwed: jest.fn(),
  queueBookingConfirmation: jest.fn(),
  sendAccessIfDue: jest.fn(),
  sendBookingConfirmation: jest.fn(),
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/domains/pricing/services/couponService', () => ({ releaseCouponUsage: jest.fn() }))
jest.mock('@/domains/notification/services/emailService', () => ({
  EMAIL_BOOKING_SELECT: { id: true },
  sendNewBookingNotificationToOwner: jest.fn(),
  sendUnexpectedPaymentToOwner: jest.fn(),
}))

// A transactional in-memory database: a failed transaction leaves nothing behind.
type Row = Record<string, unknown>
const mockState = {
  bookings: [] as Row[],
  events: [] as string[],
  notifications: [] as Row[],
  failNotifications: false,
}
jest.mock('@/shared/lib/db', () => {
  const matches = (row: Row, where: Row): boolean =>
    Object.entries(where).every(([key, cond]) => {
      if (cond === undefined) return true
      if (cond && typeof cond === 'object' && 'lt' in cond) return (row[key] as Date) < (cond.lt as Date)
      if (cond && typeof cond === 'object' && 'in' in cond) return (cond.in as unknown[]).includes(row[key])
      return row[key] === cond
    })
  const find = (where: Row) => mockState.bookings.filter((b) => matches(b, where))
  const users = [
    { id: 'owner', role: 'OWNER', notificationPrefs: { payments: false, newBookings: true } },
    { id: 'admin', role: 'ADMIN', notificationPrefs: { payments: false, systemAlerts: false } },
  ]
  const db = {
    booking: {
      findFirst: async ({ where }: { where: Row }) => (find(where)[0] ? { ...find(where)[0] } : null),
      findUnique: async ({ where }: { where: Row }) => (find(where)[0] ? { ...find(where)[0] } : null),
      findMany: async ({ where }: { where: Row }) => find(where).map((b) => ({ ...b })),
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const rows = find(where)
        rows.forEach((b) => Object.assign(b, data))
        return { count: rows.length }
      },
    },
    property: { findUnique: async () => ({ ownerId: 'owner' }) },
    user: {
      findMany: async () => users,
      findUnique: async () => users[0],
    },
    notification: {
      create: async ({ data }: { data: Row }) => (mockState.notifications.push(data), data),
      createMany: async ({ data }: { data: Row[] }) => {
        if (mockState.failNotifications) throw new Error('database down')
        mockState.notifications.push(...data)
        return { count: data.length }
      },
    },
    processedStripeEvent: {
      createMany: async ({ data: [{ id }] }: { data: { id: string }[] }) => {
        if (mockState.events.includes(id)) return { count: 0 }
        mockState.events.push(id)
        return { count: 1 }
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const saved = {
        bookings: mockState.bookings.map((b) => ({ ...b })),
        events: [...mockState.events],
        notifications: [...mockState.notifications],
      }
      try {
        return await fn(db)
      } catch (error) {
        Object.assign(mockState, saved)
        throw error
      }
    },
  }
  return { db }
})

const hold = (over: Row = {}): Row => ({
  id: 'b1',
  confirmationCode: 'RG-AAAAAA',
  status: 'PENDING',
  paymentStatus: 'UNPAID',
  source: 'WEBSITE',
  paymentIntentId: 'pi_1',
  totalPrice: 100,
  discountAmount: 20,
  expiresAt: new Date(Date.now() - 60 * 60 * 1000),
  property: { ownerId: 'owner' },
  ...over,
})
const intent = (over: Row = {}) => ({
  id: 'pi_1',
  status: 'succeeded',
  amount: 8000,
  currency: 'eur',
  metadata: { bookingId: 'b1' },
  ...over,
})
const event = (id: string, over: Row = {}) =>
  ({ id, type: 'payment_intent.succeeded', data: { object: intent(over) } }) as unknown as Stripe.Event
const alerts = () => mockState.notifications.filter((n) => n.type === 'PAYMENT_RECEIVED')
const recipients = () => alerts().map((n) => n.userId).sort()

beforeEach(() => {
  jest.resetAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  ;(jest.requireMock('stripe') as jest.Mock).mockImplementation(() => mockStripe)
  mockStripe.paymentIntents.retrieve.mockResolvedValue(intent())
  Object.assign(mockState, { bookings: [hold()], events: [], notifications: [], failNotifications: false })
})

describe('sweep finds a succeeded PaymentIntent (lost webhook)', () => {
  it('confirms once with one set of emails and notifications, also when the webhook follows', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent())

    expect(await releaseAbandonedHolds()).toEqual({ released: 0, kept: 1, failed: 0, missing: 0 })
    expect(mockState.bookings[0]).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    await processStripeEvent(event('evt_late'))
    await releaseAbandonedHolds()

    expect(mockState.notifications.map((n) => n.type)).toEqual(['BOOKING_CONFIRMED'])
    expect(sendBookingConfirmation).toHaveBeenCalledTimes(1)
    expect(sendNewBookingNotificationToOwner).toHaveBeenCalledTimes(1)
    expect(sendUnexpectedPaymentToOwner).not.toHaveBeenCalled()
  })

  it.each([
    ['amount', { amount: 10000 }],
    ['currency', { currency: 'usd' }],
  ])('does not confirm a wrong %s: owner and admins are alerted once despite preferences', async (_name, over) => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent(over))

    expect(await releaseAbandonedHolds()).toEqual({ released: 0, kept: 1, failed: 0, missing: 0 })
    await releaseAbandonedHolds()
    await processStripeEvent(event('evt_late', over))

    expect(mockState.bookings[0]).toMatchObject({ status: 'PENDING', paymentStatus: 'UNPAID' })
    expect(recipients()).toEqual(['admin', 'owner'])
    expect(sendUnexpectedPaymentToOwner).toHaveBeenCalledTimes(1)
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })

  it('alerts once about an uncaptured payment and leaves a processing one alone', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent({ status: 'processing' }))
    await releaseAbandonedHolds()
    expect(mockState.notifications).toEqual([])

    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent({ status: 'requires_capture' }))
    expect(await releaseAbandonedHolds()).toEqual({ released: 0, kept: 1, failed: 0, missing: 0 })
    await releaseAbandonedHolds()

    expect(mockState.bookings[0].status).toBe('PENDING')
    expect(recipients()).toEqual(['admin', 'owner'])
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
  })

  it('stops starting holds once the time budget is spent', async () => {
    mockState.bookings = ['1', '2', '3'].map((n) => hold({ id: `b${n}`, paymentIntentId: `pi_${n}` }))
    let clock = Date.now()
    const spy = jest.spyOn(Date, 'now').mockImplementation(() => clock)
    mockStripe.paymentIntents.retrieve.mockImplementation(async () => {
      clock += 25_000
      return intent({ status: 'processing' })
    })

    expect(await releaseAbandonedHolds()).toEqual({ released: 0, kept: 2, failed: 0, missing: 0 })
    expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })
})

describe('unexpected money', () => {
  it('confirms a booking whose success event arrives after the hold expired', async () => {
    await processStripeEvent(event('evt_1'))
    expect(mockState.bookings[0]).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
  })

  it('is alerted once per PaymentIntent, not once per event', async () => {
    mockState.bookings = [hold({ status: 'CANCELLED' })]
    await processStripeEvent(event('evt_1'))
    await processStripeEvent(event('evt_2'))

    expect(recipients()).toEqual(['admin', 'owner'])
    expect(sendUnexpectedPaymentToOwner).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['cancelled', { status: 'CANCELLED' }],
    ['unmatched', { id: 'other', paymentIntentId: 'pi_other' }],
  ])('a database failure while alerting (%s booking) rolls back the claim so Stripe retries', async (_name, over) => {
    mockState.bookings = [hold(over)]
    mockState.failNotifications = true

    await expect(processStripeEvent(event('evt_1'))).rejects.toThrow('database down')
    expect(mockState.events).toEqual([])
    expect(sendUnexpectedPaymentToOwner).not.toHaveBeenCalled()

    mockState.failNotifications = false
    await processStripeEvent(event('evt_1'))
    expect(alerts().length).toBeGreaterThan(0)
  })

  it('keeps the in-app alert when the email fails', async () => {
    mockState.bookings = [hold({ status: 'CANCELLED' })]
    ;(sendUnexpectedPaymentToOwner as jest.Mock).mockRejectedValue(new Error('resend down'))

    await expect(processStripeEvent(event('evt_1'))).resolves.toBeUndefined()
    expect(recipients()).toEqual(['admin', 'owner'])
  })
})

describe('voidPaymentForCancellation (S8)', () => {
  it('cancels the PaymentIntent of an unpaid online booking', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'requires_payment_method' })
    mockStripe.paymentIntents.cancel.mockResolvedValue({ status: 'canceled' })

    expect(await voidPaymentForCancellation('b1')).toEqual({ paymentIntentId: 'pi_1' })
    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_1')
  })

  it.each(['succeeded', 'processing', 'requires_capture'])('refuses a %s payment', async (status) => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent({ status }))
    await expect(voidPaymentForCancellation('b1')).rejects.toBeInstanceOf(PaymentInProgressError)
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
  })

  it.each(['retrieve', 'cancel'] as const)('refuses when Stripe %s fails', async (call) => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'requires_payment_method' })
    mockStripe.paymentIntents[call].mockRejectedValue(new Error('stripe down'))
    await expect(voidPaymentForCancellation('b1')).rejects.toBeInstanceOf(PaymentUnverifiedError)
  })

  it.each([
    ['manual', { source: 'MANUAL' }, undefined],
    ['paid', { paymentStatus: 'PAID' }, undefined],
    ['refunded', { paymentStatus: 'REFUNDED' }, undefined],
    ['already cancelled', { status: 'CANCELLED' }, undefined],
    ['PaymentIntent-less', { paymentIntentId: null }, { paymentIntentId: null }],
  ])('does not call Stripe for a %s booking', async (_name, over, expected) => {
    mockState.bookings = [hold(over)]
    expect(await voidPaymentForCancellation('b1')).toEqual(expected)
    expect(mockStripe.paymentIntents.retrieve).not.toHaveBeenCalled()
  })
})

describe('a succeeded payment that was refunded or does not match', () => {
  const refunded = { latest_charge: { refunded: true } }

  it.each([
    ['wrong amount', { amount: 10000 }],
    ['wrong currency', { currency: 'usd' }],
    ['partially refunded wrong amount', { amount: 10000, latest_charge: { refunded: false, amount_refunded: 100 } }],
  ])('refuses to cancel a %s payment, asking for a refund', async (_name, over) => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent(over))
    await expect(voidPaymentForCancellation('b1')).rejects.toBeInstanceOf(PaymentMismatchError)
    expect(mockState.bookings[0].status).toBe('PENDING')
  })

  it('is released by the sweep once fully refunded, and a late webhook stays silent', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent(refunded))
    expect(await releaseAbandonedHolds()).toEqual({ released: 1, kept: 0, failed: 0, missing: 0 })
    await processStripeEvent(event('evt_late'))

    expect(mockState.bookings[0]).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' })
    expect(mockState.notifications).toEqual([])
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
  })

  it('is never confirmed by a late webhook while the booking is still PENDING', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue(intent(refunded))
    await processStripeEvent(event('evt_late'))

    expect(mockState.bookings[0]).toMatchObject({ status: 'PENDING', paymentStatus: 'UNPAID' })
    expect(mockState.notifications).toEqual([])
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })
})
