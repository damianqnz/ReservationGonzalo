import {
  createCheckoutSession,
  TermsRequiredError,
  updatePaymentIntentAmount,
  processStripeEvent,
  confirmReservation,
} from '../paymentService'
import { PaymentInProgressError, BelowMinimumAmountError } from '../../errors'
import { db } from '@/shared/lib/db'
import { createNotification, notifyAllOwnerAdmins } from '@/domains/notification/services/notificationService'
import {
  sendNewBookingNotificationToOwner,
  sendUnexpectedPaymentToOwner,
} from '@/domains/notification/services/emailService'
import { sendAccessIfDue, sendBookingConfirmation } from '@/domains/notification/services/guestMessageService'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'
import type Stripe from 'stripe'

const mockStripe = {
  paymentIntents: { create: jest.fn(), retrieve: jest.fn(), update: jest.fn(), cancel: jest.fn() },
}
jest.mock('stripe', () => jest.fn())
const mockAfter: (() => Promise<unknown>)[] = []
jest.mock('next/server', () => ({ after: (work: () => Promise<unknown>) => mockAfter.push(work) }))
jest.mock('@/domains/invoicing/services/invoiceWorker', () => ({ processInvoiceJobs: jest.fn() }))
jest.mock('@/domains/invoicing/services/invoiceDeliveryService', () => ({ processInvoiceDeliveries: jest.fn() }))
jest.mock('@/domains/invoicing/services/invoiceJobService', () => ({ createInvoiceJob: jest.fn() }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({
  markConfirmationOwed: jest.fn(),
  queueBookingConfirmation: jest.fn(),
  sendAccessIfDue: jest.fn(),
  sendBookingConfirmation: jest.fn(),
}))

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  },
}))
jest.mock('@/domains/notification/services/notificationService', () => ({
  createNotification: jest.fn(),
  notifyAllOwnerAdmins: jest.fn(),
}))
jest.mock('@/domains/notification/services/emailService', () => ({
  EMAIL_BOOKING_SELECT: { id: true },
  sendNewBookingNotificationToOwner: jest.fn().mockResolvedValue(undefined),
  sendUnexpectedPaymentToOwner: jest.fn(),
}))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn().mockResolvedValue(undefined) }))
jest.mock('@/domains/booking/services/availabilityService', () => ({
  checkAvailability: jest.fn(),
  checkRoomAvailability: jest.fn(),
}))
jest.mock('@/domains/pricing/services/pricingService', () => ({ calculateTotalPrice: jest.fn() }))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; update: jest.Mock; updateMany: jest.Mock }
  $transaction: jest.Mock
}
const mockNotify = createNotification as jest.Mock
const mockNotifyOwners = notifyAllOwnerAdmins as jest.Mock

beforeEach(() => {
  jest.resetAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  ;(jest.requireMock('stripe') as jest.Mock).mockImplementation(() => mockStripe)
  mockStripe.paymentIntents.retrieve.mockResolvedValue({ latest_charge: null })
  ;(sendBookingConfirmation as jest.Mock).mockResolvedValue(undefined)
  ;(sendNewBookingNotificationToOwner as jest.Mock).mockResolvedValue(undefined)
  ;(sendPushToOwner as jest.Mock).mockResolvedValue(undefined)
  mockNotifyOwners.mockResolvedValue(undefined)
  mockDb.booking.updateMany.mockResolvedValue({ count: 1 })
})

/** Parses the structured logError lines written through console.error. */
function loggedEntries(spy: jest.SpyInstance): Array<Record<string, unknown>> {
  return spy.mock.calls.map(([line]) => JSON.parse(line as string) as Record<string, unknown>)
}

// ─── createCheckoutSession (S4) ───────────────────────────────────────────────

describe('createCheckoutSession — charges total − discount (S4)', () => {
  const pending = {
    id: 'b1',
    confirmationCode: 'RG-ABC123',
    totalPrice: 100,
    discountAmount: 20,
    status: 'PENDING',
    paymentIntentId: null as string | null,
  }

  it('creates the PaymentIntent for the discounted amount and stores its id on the booking', async () => {
    mockDb.booking.findUnique.mockResolvedValue(pending)
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 8000, currency: 'eur', metadata: { bookingId: 'b1', confirmationCode: 'RG-ABC123' } }),
    )
    expect(out).toEqual({ clientSecret: 'cs_new', paymentIntentId: 'pi_new' })
    expect(mockDb.booking.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'b1', status: 'PENDING' }),
      data: { paymentIntentId: 'pi_new' },
    })
  })

  it('charges the full total when the booking has no discount', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, discountAmount: null })
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 10000 }))
  })

  it('reuses an updatable PaymentIntent but corrects its stale amount', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({
      id: 'pi_old',
      status: 'requires_payment_method',
      amount: 10000,
      client_secret: 'cs_old',
    })
    mockStripe.paymentIntents.update.mockResolvedValue({ id: 'pi_old', client_secret: 'cs_old' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(mockStripe.paymentIntents.update).toHaveBeenCalledWith('pi_old', { amount: 8000 })
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    expect(out).toEqual({ clientSecret: 'cs_old', paymentIntentId: 'pi_old' })
  })

  it('does not touch Stripe again when the reusable PaymentIntent already has the right amount', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({
      id: 'pi_old',
      status: 'requires_payment_method',
      amount: 8000,
      client_secret: 'cs_old',
    })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    expect(out).toMatchObject({ paymentIntentId: 'pi_old' })
  })

  it('creates a new PaymentIntent when the stored one was canceled (not updatable, nothing charged)', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status: 'canceled', amount: 10000, client_secret: 'x' })
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 8000 }))
    expect(out).toEqual({ clientSecret: 'cs_new', paymentIntentId: 'pi_new' })
    expect(mockDb.booking.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'b1', status: 'PENDING' }),
      data: { paymentIntentId: 'pi_new' },
    })
  })

  it.each(['succeeded', 'processing', 'requires_capture'])(
    'never replaces a %s PaymentIntent: rejects with 409-style error, no new PI, booking untouched',
    async (status) => {
      mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_old' })
      mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status, amount: 8000, client_secret: 'x' })

      const err = await createCheckoutSession('b1', 'http://ok', 'http://cancel').catch((e: unknown) => e)

      expect(err).toBeInstanceOf(PaymentInProgressError)
      expect((err as Error).message).toBe('Payment already in progress or completed')
      expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
      expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
      expect(mockDb.booking.updateMany).not.toHaveBeenCalled()
    },
  )

  it('creates a new PaymentIntent when the stored one no longer exists in Stripe', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_gone' })
    mockStripe.paymentIntents.retrieve.mockRejectedValue(
      Object.assign(new Error('No such payment_intent'), { code: 'resource_missing' }),
    )
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')
    expect(out).toMatchObject({ paymentIntentId: 'pi_new' })
  })

  it('surfaces other Stripe errors instead of silently creating a second PaymentIntent', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockRejectedValue(new Error('network down'))

    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel')).rejects.toThrow('network down')
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
  })

  it('refuses a booking that is not PENDING without calling Stripe', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, status: 'CONFIRMED' })

    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel')).rejects.toThrow(
      'Cannot create payment for a booking with status CONFIRMED',
    )
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    expect(mockDb.booking.updateMany).not.toHaveBeenCalled()
  })
})

describe('createCheckoutSession — zero and sub-minimum final price', () => {
  const base = {
    id: 'b1',
    confirmationCode: 'RG-ABC123',
    totalPrice: 100,
    discountAmount: 100 as number | null,
    status: 'PENDING',
    paymentStatus: 'PENDING',
    paymentIntentId: null as string | null,
  }

  const freeBooking = (): FakeBooking => ({ ...pendingBooking(), paymentIntentId: null, totalPrice: 100, discountAmount: 100 })

  it('final price 0: confirms the booking as PAID through the confirm transaction, never calls Stripe', async () => {
    const { world, tx } = makeWorld(freeBooking())
    mockDb.booking.findUnique.mockResolvedValue(base) // after makeWorld, which stubs findUnique for the email lookup

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel', true)

    expect(out).toEqual({ confirmedWithoutPayment: true, bookingId: 'b1', confirmationCode: 'RG-ABC123' })
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'b1', status: 'PENDING', totalPrice: 100, discountAmount: 100 }),
      data: { status: 'CONFIRMED', paymentStatus: 'PAID' },
    })
    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(mockNotify).toHaveBeenCalledTimes(1)
    expect(mockNotify.mock.calls[0][1]).toBe(tx)
    await new Promise((r) => setImmediate(r))
    expect(sendBookingConfirmation).toHaveBeenCalledTimes(1)
  })

  it('a re-POST for an already confirmed free booking is refused (not PENDING), nothing changes', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, status: 'CONFIRMED' })
    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel')).rejects.toThrow(
      'Cannot create payment for a booking with status CONFIRMED',
    )
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })

  it('final price 0 with a leftover updatable PaymentIntent: cancels it first so it can never be paid', async () => {
    makeWorld({ ...freeBooking(), paymentIntentId: 'pi_old' })
    mockDb.booking.findUnique.mockResolvedValue({ ...base, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status: 'requires_payment_method' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel', true)

    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_old')
    expect(out).toMatchObject({ confirmedWithoutPayment: true })
  })

  it('final price 0 with a PaymentIntent already processing/succeeded: 409-style error, not confirmed for free', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status: 'processing' })

    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel', true)).rejects.toBeInstanceOf(PaymentInProgressError)
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })

  it('post-commit effects failing never turns the confirmed free booking into an error (L14 R3-003/R4-002)', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    makeWorld(freeBooking())
    mockDb.booking.findUnique
      .mockResolvedValueOnce({ ...base, paymentIntentId: null })
      .mockRejectedValueOnce(new Error('effects read failed'))

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel', true)

    expect(out).toEqual({ confirmedWithoutPayment: true, bookingId: 'b1', confirmationCode: 'RG-ABC123' })
    await new Promise((r) => setImmediate(r))
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
    expect(loggedEntries(errorSpy)).toEqual([
      expect.objectContaining({ scope: 'paymentService confirmation effects', message: 'effects read failed' }),
    ])
    errorSpy.mockRestore()
  })

  it('compares the €0.50 minimum in integer cents, through the shared helper (L14 R3-001)', async () => {
    // €0.494 rounds to 49 cents: below the minimum, rejected before anything is touched
    mockDb.booking.findUnique.mockResolvedValue({ ...base, discountAmount: 100 - 0.494 })

    const err = await createCheckoutSession('b1', 'http://ok', 'http://cancel').catch((e: unknown) => e)

    expect(err).toBeInstanceOf(BelowMinimumAmountError)
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
  })

  it.each([0.01, 0.49])('final price €%s is below Stripe\'s €0.50 minimum: rejected, Stripe and booking untouched', async (final) => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, discountAmount: 100 - final })

    const err = await createCheckoutSession('b1', 'http://ok', 'http://cancel').catch((e: unknown) => e)

    expect(err).toBeInstanceOf(BelowMinimumAmountError)
    expect((err as Error).message).toMatch(/0\.50/)
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
    expect(mockDb.booking.updateMany).not.toHaveBeenCalled()
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })

  it('€0.50 exactly is still charged through Stripe (PRESERVE)', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, discountAmount: 99.5 })
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 50 }))
    expect(out).toEqual({ clientSecret: 'cs_new', paymentIntentId: 'pi_new' })
  })

  it('final price 0 WITHOUT accepted terms and a leftover updatable PaymentIntent: cancels it first, then TermsRequiredError, no confirm (R4-001)', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status: 'requires_payment_method' })

    const err = await createCheckoutSession('b1', 'http://ok', 'http://cancel').catch((e: unknown) => e)

    expect(err).toBeInstanceOf(TermsRequiredError)
    expect((err as TermsRequiredError).code).toBe('TERMS_REQUIRED')
    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_old')
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
    expect(mockDb.$transaction).not.toHaveBeenCalled()
    expect(mockDb.booking.updateMany).not.toHaveBeenCalled()
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })

  it('final price 0 WITHOUT accepted terms and a processing PaymentIntent: PaymentInProgressError first, no cancel, no confirm (R4-001)', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, paymentIntentId: 'pi_old' })
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status: 'processing' })

    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel')).rejects.toBeInstanceOf(PaymentInProgressError)
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
    expect(mockDb.$transaction).not.toHaveBeenCalled()
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })

  it.each([false, undefined])('termsAccepted=%s is not acceptance: a free booking is never confirmed', async (terms) => {
    mockDb.booking.findUnique.mockResolvedValue(base)
    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel', terms)).rejects.toBeInstanceOf(TermsRequiredError)
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })

  it('a paid booking needs no terms through this endpoint (PRESERVE)', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...base, discountAmount: 0 })
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

    expect(out).toEqual({ clientSecret: 'cs_new', paymentIntentId: 'pi_new' })
  })
})

describe('updatePaymentIntentAmount (used by /api/coupons/apply)', () => {
  it('sets the Stripe amount in cents from the final price', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_payment_method', amount: 10000 })
    mockStripe.paymentIntents.update.mockResolvedValue({})
    await updatePaymentIntentAmount('pi_1', 80)
    expect(mockStripe.paymentIntents.update).toHaveBeenCalledWith('pi_1', { amount: 8000 })
  })

  it('final price 0: cancels the PaymentIntent instead of asking Stripe for an amount it rejects', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_payment_method', amount: 10000 })
    mockStripe.paymentIntents.cancel.mockResolvedValue({})
    await updatePaymentIntentAmount('pi_1', 0)
    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_1')
    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
  })

  it('a sub-minimum final price is rejected without touching Stripe', async () => {
    await expect(updatePaymentIntentAmount('pi_1', 0.3)).rejects.toBeInstanceOf(BelowMinimumAmountError)
    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
  })

  it.each(['succeeded', 'processing', 'requires_capture'] as const)(
    'checks the PaymentIntent status first: a %s one is never updated or freed, it answers 409 PAYMENT_IN_PROGRESS (L13 R3-004, L14 R4-003)',
    async (status) => {
      mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', status, amount: 8000 })

      const err = await updatePaymentIntentAmount('pi_1', 0).catch((e: unknown) => e)

      expect(err).toBeInstanceOf(PaymentInProgressError)
      expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
      expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
    },
  )

  it('a settled (canceled) PaymentIntent needs no free: final price 0 returns without cancelling or updating', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', status: 'canceled', amount: 8000 })

    await expect(updatePaymentIntentAmount('pi_1', 0)).resolves.toBeUndefined()

    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
  })

  it('an updatable PaymentIntent is cancelled for a zero final price after the status check', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_payment_method', amount: 8000 })
    mockStripe.paymentIntents.cancel.mockResolvedValue({})

    await updatePaymentIntentAmount('pi_1', 0)

    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_1')
  })

  it('moves the amount of an updatable PaymentIntent after the status check (PRESERVE)', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_payment_method', amount: 10000 })
    mockStripe.paymentIntents.update.mockResolvedValue({})

    await updatePaymentIntentAmount('pi_1', 80)

    expect(mockStripe.paymentIntents.update).toHaveBeenCalledWith('pi_1', { amount: 8000 })
  })
})

// ─── processStripeEvent (S6) ──────────────────────────────────────────────

type FakeBooking = { id: string; status: string; paymentStatus: string; paymentIntentId: string | null; confirmationCode: string; totalPrice: number; discountAmount: number }

/** In-memory fake of the tables the webhook touches, with an ordered call log. */
function makeWorld(booking: FakeBooking | null, seenEvents: string[] = []) {
  const calls: string[] = []
  const world = {
    booking,
    events: new Set(seenEvents),
    calls,
    deleteMany: jest.fn(),
  }
  const tx = {
    processedStripeEvent: {
      createMany: jest.fn(async ({ data }: { data: { id: string }[] }) => {
        calls.push('claim')
        const fresh = data.filter((d) => !world.events.has(d.id))
        fresh.forEach((d) => world.events.add(d.id))
        return { count: fresh.length }
      }),
    },
    booking: {
      updateMany: jest.fn(
        async ({ where, data }: { where: Partial<FakeBooking>; data: Partial<FakeBooking> }) => {
          calls.push('updateMany')
          const b = world.booking
          const matches =
            b && Object.entries(where).every(([key, value]) => b[key as keyof FakeBooking] === value)
          if (!matches || !b) return { count: 0 }
          Object.assign(b, data)
          return { count: 1 }
        },
      ),
      findFirst: jest.fn(async ({ where }: { where: { id?: string; paymentIntentId?: string } }) => {
        const b = world.booking
        if (!b) return null
        if (where.paymentIntentId !== undefined && b.paymentIntentId !== where.paymentIntentId) return null
        if (where.id !== undefined && b.id !== where.id) return null
        return {
          id: b.id,
          status: b.status,
          paymentStatus: b.paymentStatus,
          totalPrice: b.totalPrice,
          discountAmount: b.discountAmount,
          paymentIntentId: b.paymentIntentId,
          confirmationCode: b.confirmationCode,
          property: { ownerId: 'owner-1' },
        }
      }),
      findUnique: jest.fn(async () =>
        world.booking
          ? {
              id: world.booking.id,
              checkIn: new Date('2025-01-10T00:00:00Z'),
              checkOut: new Date('2025-01-14T00:00:00Z'),
              property: { id: 'prop-1' },
              room: { id: 'house', type: 'ENTIRE_PLACE' },
            }
          : null,
      ),
    },
    roomBlockedDate: { deleteMany: world.deleteMany },
  }
  mockDb.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn(tx))
  mockDb.booking.findUnique.mockResolvedValue({ id: 'b1', guestName: 'Ana', nights: 2 })
  mockNotify.mockResolvedValue(null)
  return { world, tx }
}

const pendingBooking = (): FakeBooking => ({
  id: 'b1',
  status: 'PENDING',
  paymentStatus: 'PENDING',
  paymentIntentId: 'pi_1',
  confirmationCode: 'RG-ABC123',
  totalPrice: 80,
  discountAmount: 0,
})

const succeeded = (id = 'evt_1') =>
  ({ id, type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', amount: 8000, currency: 'eur', metadata: { bookingId: 'b1' } } } }) as unknown as Stripe.Event
const failed = (id = 'evt_2') =>
  ({ id, type: 'payment_intent.payment_failed', data: { object: { id: 'pi_1', metadata: { bookingId: 'b1' } } } }) as unknown as Stripe.Event

describe('processStripeEvent — payment_intent.succeeded', () => {
  it('claims the event id first, then confirms the PENDING booking and notifies inside the same transaction', async () => {
    const { world, tx } = makeWorld(pendingBooking())

    await processStripeEvent(succeeded())

    expect(world.calls).toEqual(['claim', 'updateMany'])
    expect(tx.processedStripeEvent.createMany).toHaveBeenCalledWith({
      data: [{ id: 'evt_1', type: 'payment_intent.succeeded' }],
      skipDuplicates: true,
    })
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', status: 'PENDING', paymentStatus: 'PENDING', paymentIntentId: 'pi_1', totalPrice: 80, discountAmount: 0 },
      data: { status: 'CONFIRMED', paymentStatus: 'PAID' },
    })
    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(mockNotify).toHaveBeenCalledTimes(1)
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      type: 'BOOKING_CONFIRMED',
      data: { bookingId: 'b1', confirmationCode: 'RG-ABC123' },
    })
    expect(mockNotify.mock.calls[0][1]).toBe(tx)
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1)
  })

  it('sends the confirmation emails once, after the transaction', async () => {
    makeWorld(pendingBooking())
    await processStripeEvent(succeeded())
    await new Promise((r) => setImmediate(r))
    // The access details may already be due for a booking confirmed this late
    expect(sendAccessIfDue).toHaveBeenCalledWith({ bookingIds: [expect.any(String)] })
    expect(sendBookingConfirmation).toHaveBeenCalledTimes(1)
    expect(sendNewBookingNotificationToOwner).toHaveBeenCalledTimes(1)
  })

  it('pushes only to the booking property owner, typed so their notificationPrefs apply (T5-F2)', async () => {
    makeWorld(pendingBooking())
    await processStripeEvent(succeeded())
    await new Promise((r) => setImmediate(r))
    expect(sendPushToOwner).toHaveBeenCalledTimes(1)
    expect(sendPushToOwner).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/dashboard/reservations' }),
      { type: 'BOOKING_CONFIRMED', ownerId: 'owner-1' },
    )
  })

  it('logs a failed email/push (S30) without failing the already-committed confirmation', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const { world } = makeWorld(pendingBooking())
    ;(sendBookingConfirmation as jest.Mock).mockRejectedValue(new Error('resend down'))
    ;(sendPushToOwner as jest.Mock).mockRejectedValue(new Error('push down'))

    await expect(processStripeEvent(succeeded())).resolves.toBeUndefined()

    expect(world.booking?.status).toBe('CONFIRMED')
    const logged = errorSpy.mock.calls.map(([line]) => JSON.parse(line as string))
    expect(logged).toEqual([
      expect.objectContaining({ scope: 'paymentService confirmation effects', message: 'resend down' }),
      expect.objectContaining({ scope: 'paymentService confirmation effects', message: 'push down' }),
    ])
    errorSpy.mockRestore()
  })

  it('is a no-op on a replayed event id: nothing updated, no notification, no emails', async () => {
    const { world, tx } = makeWorld(pendingBooking(), ['evt_1'])

    await processStripeEvent(succeeded('evt_1'))
    await new Promise((r) => setImmediate(r))

    expect(tx.booking.updateMany).not.toHaveBeenCalled()
    expect(world.booking?.status).toBe('PENDING')
    expect(mockNotify).not.toHaveBeenCalled()
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })

  it('does not notify or email again when the booking was already confirmed by another event', async () => {
    const b = { ...pendingBooking(), status: 'CONFIRMED', paymentStatus: 'PAID' }
    const { world } = makeWorld(b)

    await processStripeEvent(succeeded('evt_9'))
    await new Promise((r) => setImmediate(r))

    expect(world.booking?.status).toBe('CONFIRMED')
    expect(mockNotify).not.toHaveBeenCalled()
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })

  it('acknowledges a succeeded payment that matches no booking: logged + persisted owner signal, never a 500 retry storm (L13 R4-003, L14 R4-004)', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    makeWorld(null)

    await expect(processStripeEvent(succeeded())).resolves.toBeUndefined()

    expect(loggedEntries(errorSpy)).toEqual([
      expect.objectContaining({
        scope: 'paymentService webhook',
        message: 'payment succeeded for a PaymentIntent that matches no booking',
        context: expect.objectContaining({ paymentIntentId: 'pi_1' }),
      }),
    ])
    // persisted reconciliation signal: every OWNER/ADMIN gets an in-app notification
    expect(mockNotifyOwners).toHaveBeenCalledTimes(1)
    expect(mockNotifyOwners.mock.calls[0][0]).toMatchObject({
      type: 'PAYMENT_RECEIVED',
      data: { paymentIntentId: 'pi_1' },
    })
    errorSpy.mockRestore()
  })

  it('throws when the owner alert cannot be stored, so Stripe retries', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    makeWorld(null)
    mockNotifyOwners.mockRejectedValue(new Error('notify down'))

    await expect(processStripeEvent(succeeded())).rejects.toThrow('notify down')
    jest.restoreAllMocks()
  })

  it('keeps throwing for a transient failure so Stripe retries (L13 R4-003)', async () => {
    makeWorld(pendingBooking())
    mockDb.$transaction.mockRejectedValue(new Error('db down'))
    await expect(processStripeEvent(succeeded())).rejects.toThrow('db down')
  })

  it('a failing post-commit booking read is only logged: the committed confirmation is never a 500 (L13 R3-002/R4-004)', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const { world } = makeWorld(pendingBooking())
    mockDb.booking.findUnique.mockRejectedValue(new Error('read failed'))

    await expect(processStripeEvent(succeeded())).resolves.toBeUndefined()
    await new Promise((r) => setImmediate(r))

    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
    expect(loggedEntries(errorSpy)).toEqual([
      expect.objectContaining({ scope: 'paymentService confirmation effects', message: 'read failed' }),
    ])
    errorSpy.mockRestore()
  })

  it('propagates a notification failure so the transaction (and the claim) roll back', async () => {
    makeWorld(pendingBooking())
    mockNotify.mockRejectedValue(new Error('notify failed'))
    await expect(processStripeEvent(succeeded())).rejects.toThrow('notify failed')
  })
})

describe('confirmation is conditional on the price it compared (L10)', () => {
  /** The price changes between the confirmation's read and its write. */
  function changeBeforeWrite(world: { booking: FakeBooking | null }, tx: ReturnType<typeof makeWorld>['tx'], change: Partial<FakeBooking>) {
    const write = tx.booking.updateMany.getMockImplementation()!
    tx.booking.updateMany.mockImplementationOnce(async (args) => {
      Object.assign(world.booking!, change)
      return write(args)
    })
  }

  it('never confirms a different price', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const { world, tx } = makeWorld(pendingBooking())
    changeBeforeWrite(world, tx, { totalPrice: 100 })

    await processStripeEvent(succeeded())

    expect(world.booking).toMatchObject({ status: 'PENDING', totalPrice: 100 })
    expect(mockNotify).not.toHaveBeenCalled()
    expect(mockNotifyOwners).toHaveBeenCalledTimes(1)
    errorSpy.mockRestore()
  })

  it('re-reads and confirms a payment that still matches, without an alert', async () => {
    const { world, tx } = makeWorld(pendingBooking())
    changeBeforeWrite(world, tx, { totalPrice: 100, discountAmount: 20 })

    await processStripeEvent(succeeded())

    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(mockNotifyOwners).not.toHaveBeenCalled()
  })

  it('gives up after a bounded number of changes, so Stripe redelivers', async () => {
    const { world, tx } = makeWorld(pendingBooking())
    tx.booking.updateMany.mockResolvedValue({ count: 0 })

    await expect(processStripeEvent(succeeded())).rejects.toThrow('kept changing')

    expect(tx.booking.updateMany).toHaveBeenCalledTimes(3)
    expect(world.booking?.status).toBe('PENDING')
    expect(mockNotifyOwners).not.toHaveBeenCalled()
  })
})

describe('processStripeEvent — payment_intent.succeeded falls back to metadata.bookingId', () => {
  it('confirms the booking named in the metadata when it has no PaymentIntent stored yet, and stores it', async () => {
    const { world, tx } = makeWorld({ ...pendingBooking(), paymentIntentId: null })

    await processStripeEvent(succeeded())

    expect(tx.booking.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'b1', status: 'PENDING', paymentStatus: 'PENDING', paymentIntentId: null, totalPrice: 80, discountAmount: 0 },
      data: { status: 'CONFIRMED', paymentStatus: 'PAID', paymentIntentId: 'pi_1' },
    })
    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID', paymentIntentId: 'pi_1' })
    expect(mockNotify).toHaveBeenCalledTimes(1)
  })

  it('does NOT confirm a booking whose stored PaymentIntent is a different one: logs it and acknowledges (no throw)', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const { world } = makeWorld({ ...pendingBooking(), paymentIntentId: 'pi_other' })

    await expect(processStripeEvent(succeeded())).resolves.toBeUndefined()
    await new Promise((r) => setImmediate(r))

    expect(world.booking).toMatchObject({ status: 'PENDING', paymentStatus: 'PENDING', paymentIntentId: 'pi_other' })
    expect(mockNotify).not.toHaveBeenCalled()
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
    const logged = errorSpy.mock.calls.map(([line]) => JSON.parse(line as string))
    expect(logged).toEqual([
      expect.objectContaining({
        scope: 'paymentService confirm',
        context: expect.objectContaining({ bookingId: 'b1', paymentIntentId: 'pi_1', storedPaymentIntentId: 'pi_other' }),
      }),
    ])
    errorSpy.mockRestore()
  })

  it('acknowledges instead of throwing when neither the PaymentIntent nor the metadata booking exists (L13 R4-003)', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    makeWorld(null)

    await expect(processStripeEvent(succeeded())).resolves.toBeUndefined()

    expect(mockNotifyOwners).toHaveBeenCalledTimes(1)
    expect(loggedEntries(errorSpy)).toEqual([
      expect.objectContaining({ scope: 'paymentService webhook' }),
    ])
    errorSpy.mockRestore()
  })

  it('acknowledges when the event has no bookingId metadata and no booking has the PaymentIntent', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    makeWorld({ ...pendingBooking(), paymentIntentId: null })
    const evt = { id: 'evt_5', type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', amount: 8000, currency: 'eur', metadata: {} } } } as unknown as Stripe.Event

    await expect(processStripeEvent(evt)).resolves.toBeUndefined()

    expect(mockNotifyOwners).toHaveBeenCalledTimes(1)
    errorSpy.mockRestore()
  })
})

describe('processStripeEvent — payment_intent.payment_failed (S1, S5)', () => {
  it.each([
    ['PENDING', 'UNPAID'],
    ['CONFIRMED', 'PAID'],
  ])('never touches a %s booking, its dates or its blocks', async (status, paymentStatus) => {
    const { world } = makeWorld({ ...pendingBooking(), status, paymentStatus })

    await processStripeEvent(failed())

    expect(world.booking).toMatchObject({ status, paymentStatus, paymentIntentId: 'pi_1' })
    expect(world.deleteMany).not.toHaveBeenCalled()
    expect(mockNotify).not.toHaveBeenCalled()
    expect(mockNotifyOwners).not.toHaveBeenCalled()
  })

  it('decline then success confirms once', async () => {
    const { world } = makeWorld(pendingBooking())

    await processStripeEvent(failed())
    await processStripeEvent(succeeded())

    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(mockNotify).toHaveBeenCalledTimes(1)
  })
})

describe('processStripeEvent — money for a booking that is not awaiting it (S4)', () => {
  const paid = (id = 'evt_1') =>
    ({ id, type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', amount: 8000, currency: 'eur', metadata: { bookingId: 'b1' } } } }) as unknown as Stripe.Event

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => jest.restoreAllMocks())

  it.each([
    ['cancelled', { status: 'CANCELLED', paymentStatus: 'UNPAID' }],
    ['confirmed by hand and unpaid', { status: 'CONFIRMED', paymentStatus: 'UNPAID' }],
    ['holding another PaymentIntent', { paymentIntentId: 'pi_other' }],
  ])('%s: notifies the owner and admins once, in the claim transaction, and emails the owner', async (_name, state) => {
    const booking = { ...pendingBooking(), ...state }
    const { world, tx } = makeWorld({ ...booking })

    await processStripeEvent(paid())
    await processStripeEvent(paid())

    expect(world.booking).toEqual(booking)
    expect(mockNotifyOwners).toHaveBeenCalledTimes(1)
    expect(mockNotifyOwners).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'PAYMENT_RECEIVED',
        message: expect.stringContaining('€80.00'),
        data: expect.objectContaining({ bookingId: 'b1', paymentIntentId: 'pi_1' }),
      }),
      { ownerId: 'owner-1', client: tx, mandatory: true },
    )
    expect(sendUnexpectedPaymentToOwner).toHaveBeenCalledTimes(1)
    expect(sendUnexpectedPaymentToOwner).toHaveBeenCalledWith(expect.objectContaining({ id: 'b1' }), 8000)
    expect(sendBookingConfirmation).not.toHaveBeenCalled()
  })

  it('a failing notification rolls back, so Stripe retries', async () => {
    makeWorld({ ...pendingBooking(), status: 'CANCELLED', paymentStatus: 'UNPAID' })
    mockNotifyOwners.mockRejectedValue(new Error('notify down'))
    await expect(processStripeEvent(paid())).rejects.toThrow('notify down')
  })

  it.each(['CONFIRMED', 'COMPLETED', 'CANCELLED'])('is silent for a %s booking whose payment is already recorded', async (status) => {
    makeWorld({ ...pendingBooking(), status, paymentStatus: 'PAID' })
    await processStripeEvent(paid('evt_7'))
    expect(mockNotifyOwners).not.toHaveBeenCalled()
    expect(sendUnexpectedPaymentToOwner).not.toHaveBeenCalled()
  })
})

describe('processStripeEvent — other events', () => {
  it('ignores unhandled event types without opening a transaction', async () => {
    const evt = { id: 'evt_x', type: 'charge.refunded', data: { object: {} } } as unknown as Stripe.Event
    await processStripeEvent(evt)
    expect(mockDb.$transaction).not.toHaveBeenCalled()
  })
})

describe('confirmReservation (idempotent public helper)', () => {
  it('confirms a PENDING booking, passing the transaction client to createNotification', async () => {
    const { tx } = makeWorld(pendingBooking())
    await confirmReservation('pi_1')
    expect(mockNotify.mock.calls[0][1]).toBe(tx)
  })

  it('throws when no booking has the PaymentIntent', async () => {
    makeWorld(null)
    await expect(confirmReservation('pi_x')).rejects.toThrow('Booking not found for paymentIntentId: pi_x')
  })
})

// ─── S3: no new payment on a booking that can no longer be paid ───────────────

describe('createCheckoutSession — booking no longer payable (S3)', () => {
  const row = {
    id: 'b1', confirmationCode: 'RG-ABC123', totalPrice: 100, discountAmount: 0,
    status: 'PENDING', paymentStatus: 'UNPAID', paymentIntentId: 'pi_old', expiresAt: null as Date | null,
  }

  it.each([
    ['an expired hold', { expiresAt: new Date(Date.now() - 1000) }],
    ['a cancelled booking', { status: 'CANCELLED' }],
    ['a paid booking', { paymentStatus: 'PAID' }],
  ])('refuses %s before calling Stripe', async (_name, state) => {
    mockDb.booking.findUnique.mockResolvedValue({ ...row, ...state })

    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel', true)).rejects.toMatchObject({
      code: 'BOOKING_NOT_PAYABLE',
    })
    expect(mockStripe.paymentIntents.retrieve).not.toHaveBeenCalled()
    expect(mockStripe.paymentIntents.create).not.toHaveBeenCalled()
  })

  it('drops the new PaymentIntent when the booking changed while it was being created', async () => {
    mockDb.booking.findUnique
      .mockResolvedValueOnce({ ...row, paymentIntentId: null })
      .mockResolvedValueOnce({ ...row, status: 'CANCELLED' })
    mockDb.booking.updateMany.mockResolvedValue({ count: 0 })
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    await expect(createCheckoutSession('b1', 'http://ok', 'http://cancel', true)).rejects.toMatchObject({
      code: 'BOOKING_NOT_PAYABLE',
    })
    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_new')
  })
})

describe('invoicing after the response', () => {
  const jobs = processInvoiceJobs as jest.Mock
  const deliveries = processInvoiceDeliveries as jest.Mock

  async function confirm() {
    mockAfter.length = 0
    makeWorld(pendingBooking())
    await processStripeEvent(succeeded())
    expect(mockAfter).toHaveLength(1)
  }

  it('answers Stripe without waiting, then issues and delivers', async () => {
    jobs.mockReturnValue(new Promise(() => {}))
    await confirm()
    expect(jobs).not.toHaveBeenCalled()
    expect(deliveries).not.toHaveBeenCalled()

    jobs.mockResolvedValue({})
    deliveries.mockResolvedValue({})
    await mockAfter[0]()
    const filter = { bookingIds: ['b1'], deadline: expect.any(Number) }
    expect(jobs).toHaveBeenCalledWith(filter)
    expect(deliveries).toHaveBeenCalledWith(filter)
    expect(jobs.mock.invocationCallOrder[0]).toBeLessThan(deliveries.mock.invocationCallOrder[0])
  })

  it('delivers even when issuing fails, and logs each failure on its own', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    jobs.mockRejectedValue(new Error('issue down'))
    deliveries.mockRejectedValue(new Error('delivery down'))
    await confirm()

    await expect(mockAfter[0]()).resolves.not.toThrow()

    expect(loggedEntries(errorSpy)).toEqual([
      expect.objectContaining({ scope: 'paymentService invoice', message: 'issue down' }),
      expect.objectContaining({ scope: 'paymentService invoice email', message: 'delivery down' }),
    ])
    errorSpy.mockRestore()
  })
})
