/** @jest-environment node */
import type Stripe from 'stripe'
import { createCheckoutSession, processStripeEvent, releaseAbandonedHolds } from '../paymentService'
import { db } from '@/shared/lib/db'
import { processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'

const mockAfter: (() => unknown)[] = []
jest.mock('next/server', () => ({
  after: (work: unknown) => typeof work === 'function' && mockAfter.push(work as () => unknown),
}))
const intent = { id: 'pi_1', status: 'succeeded', amount: 10000, currency: 'eur', metadata: {}, latest_charge: null }
jest.mock('stripe', () => jest.fn(() => ({ paymentIntents: { retrieve: async () => intent } })))
jest.mock('@/domains/invoicing/services/invoiceWorker', () => ({ processInvoiceJobs: jest.fn(async () => ({})) }))
jest.mock('@/domains/invoicing/services/invoiceDeliveryService', () => ({
  processInvoiceDeliveries: jest.fn(async () => ({})),
}))
jest.mock('@/domains/invoicing/services/invoiceJobService', () => ({ createInvoiceJob: jest.fn() }))
jest.mock('@/domains/booking/services/reservationService', () => ({}))
jest.mock('@/domains/notification/services/guestMessageService', () => ({
  markConfirmationOwed: jest.fn(),
  queueBookingConfirmation: jest.fn(),
  sendAccessIfDue: jest.fn(),
  sendBookingConfirmation: jest.fn(),
}))
jest.mock('@/domains/notification/services/notificationService', () => ({
  createNotification: jest.fn(),
  notifyAllOwnerAdmins: jest.fn(),
}))
jest.mock('@/domains/notification/services/emailService', () => ({ EMAIL_BOOKING_SELECT: {} }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: { booking: { findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() }, $transaction: jest.fn() },
}))

const booking = {
  id: 'b1',
  confirmationCode: 'RG-1',
  status: 'PENDING',
  paymentStatus: 'UNPAID',
  paymentIntentId: 'pi_1',
  totalPrice: 100,
  discountAmount: 0,
  expiresAt: null,
  property: { ownerId: 'o1', title: 'Casa' },
}
const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; findMany: jest.Mock; updateMany: jest.Mock }
  $transaction: jest.Mock
}

beforeEach(() => {
  mockAfter.length = 0
  jest.clearAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  const tx = {
    booking: { updateMany: async () => ({ count: 1 }), findFirst: async () => booking },
    processedStripeEvent: { createMany: async () => ({ count: 1 }) },
  }
  mockDb.$transaction.mockImplementation((work: (client: unknown) => unknown) => work(tx))
  mockDb.booking.updateMany.mockResolvedValue({ count: 1 })
})

async function runAfter() {
  await Promise.all(mockAfter.map((work) => work()))
}

const webhook = () =>
  processStripeEvent({ id: 'evt', type: 'payment_intent.succeeded', data: { object: intent } } as unknown as Stripe.Event)
async function freeCheckout() {
  mockDb.booking.findUnique.mockResolvedValueOnce({ ...booking, totalPrice: 0, paymentIntentId: null })
  await createCheckoutSession('b1', 'http://ok', 'http://no', true)
}

describe('the invoicing run after a confirmation', () => {
  it.each([
    ['the webhook', webhook],
    ['a free checkout', freeCheckout],
  ])('shares one budget between issuing and delivery after %s', async (_label, confirm) => {
    await confirm()
    const before = Date.now()
    await runAfter()
    const [[issuing]] = (processInvoiceJobs as jest.Mock).mock.calls
    const [[delivering]] = (processInvoiceDeliveries as jest.Mock).mock.calls
    expect(delivering.deadline).toBe(issuing.deadline)
    // Both longest jobs fit: 60 s and 55 s
    expect(issuing.deadline).toBeGreaterThanOrEqual(before + 115_000)
    expect(issuing.deadline).toBeLessThanOrEqual(Date.now() + 120_000)
  })

  it('is left to the invoices cron when the hold sweep confirms', async () => {
    mockDb.booking.findMany.mockResolvedValue([{ id: 'b1', paymentIntentId: 'pi_1' }])
    expect(await releaseAbandonedHolds()).toMatchObject({ kept: 1 })
    await runAfter()
    expect(processInvoiceJobs).not.toHaveBeenCalled()
  })
})
