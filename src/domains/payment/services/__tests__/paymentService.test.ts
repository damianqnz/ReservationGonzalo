import {
  createCheckoutSession,
  updatePaymentIntentAmount,
  processStripeEvent,
  confirmReservation,
} from '../paymentService'
import { db } from '@/shared/lib/db'
import { createNotification } from '@/domains/notification/services/notificationService'
import {
  sendBookingConfirmationToGuest,
  sendNewBookingNotificationToOwner,
} from '@/domains/notification/services/emailService'
import { sendPushToOwner } from '@/shared/lib/webPush'
import type Stripe from 'stripe'

const mockStripe = {
  paymentIntents: { create: jest.fn(), retrieve: jest.fn(), update: jest.fn() },
}
jest.mock('stripe', () => jest.fn())

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  },
}))
jest.mock('@/domains/notification/services/notificationService', () => ({
  createNotification: jest.fn(),
}))
jest.mock('@/domains/notification/services/emailService', () => ({
  EMAIL_BOOKING_SELECT: { id: true },
  sendBookingConfirmationToGuest: jest.fn().mockResolvedValue(undefined),
  sendNewBookingNotificationToOwner: jest.fn().mockResolvedValue(undefined),
}))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn().mockResolvedValue(undefined) }))
jest.mock('@/domains/booking/services/availabilityService', () => ({
  checkAvailability: jest.fn(),
  checkRoomAvailability: jest.fn(),
}))
jest.mock('@/domains/pricing/services/pricingService', () => ({ calculateTotalPrice: jest.fn() }))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; update: jest.Mock }
  $transaction: jest.Mock
}
const mockNotify = createNotification as jest.Mock

beforeEach(() => {
  jest.resetAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  ;(jest.requireMock('stripe') as jest.Mock).mockImplementation(() => mockStripe)
  ;(sendBookingConfirmationToGuest as jest.Mock).mockResolvedValue(undefined)
  ;(sendNewBookingNotificationToOwner as jest.Mock).mockResolvedValue(undefined)
  ;(sendPushToOwner as jest.Mock).mockResolvedValue(undefined)
})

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
    expect(mockDb.booking.update).toHaveBeenCalledWith({
      where: { id: 'b1' },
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
    expect(out.paymentIntentId).toBe('pi_old')
  })

  it.each(['succeeded', 'canceled', 'processing'])(
    'creates a new PaymentIntent when the stored one is %s (not updatable)',
    async (status) => {
      mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_old' })
      mockStripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_old', status, amount: 10000, client_secret: 'x' })
      mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

      const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')

      expect(mockStripe.paymentIntents.update).not.toHaveBeenCalled()
      expect(mockStripe.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 8000 }))
      expect(out.paymentIntentId).toBe('pi_new')
      expect(mockDb.booking.update).toHaveBeenCalledWith({
        where: { id: 'b1' },
        data: { paymentIntentId: 'pi_new' },
      })
    },
  )

  it('creates a new PaymentIntent when the stored one no longer exists in Stripe', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...pending, paymentIntentId: 'pi_gone' })
    mockStripe.paymentIntents.retrieve.mockRejectedValue(
      Object.assign(new Error('No such payment_intent'), { code: 'resource_missing' }),
    )
    mockStripe.paymentIntents.create.mockResolvedValue({ id: 'pi_new', client_secret: 'cs_new' })

    const out = await createCheckoutSession('b1', 'http://ok', 'http://cancel')
    expect(out.paymentIntentId).toBe('pi_new')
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
    expect(mockDb.booking.update).not.toHaveBeenCalled()
  })
})

describe('updatePaymentIntentAmount (used by /api/coupons/apply)', () => {
  it('sets the Stripe amount in cents from the final price', async () => {
    mockStripe.paymentIntents.update.mockResolvedValue({})
    await updatePaymentIntentAmount('pi_1', 80)
    expect(mockStripe.paymentIntents.update).toHaveBeenCalledWith('pi_1', { amount: 8000 })
  })
})

// ─── processStripeEvent (S6) ──────────────────────────────────────────────────

type FakeBooking = { id: string; status: string; paymentStatus: string; paymentIntentId: string; confirmationCode: string }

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
        async ({ where, data }: { where: { id?: string; paymentIntentId?: string; status: string }; data: Partial<FakeBooking> }) => {
          calls.push('updateMany')
          const b = world.booking
          const matches =
            b &&
            b.status === where.status &&
            (where.id === undefined || b.id === where.id) &&
            (where.paymentIntentId === undefined || b.paymentIntentId === where.paymentIntentId)
          if (!matches || !b) return { count: 0 }
          Object.assign(b, data)
          return { count: 1 }
        },
      ),
      findFirst: jest.fn(async () =>
        world.booking
          ? {
              id: world.booking.id,
              status: world.booking.status,
              confirmationCode: world.booking.confirmationCode,
              property: { ownerId: 'owner-1' },
            }
          : null,
      ),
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
})

const succeeded = (id = 'evt_1') =>
  ({ id, type: 'payment_intent.succeeded', data: { object: { id: 'pi_1', metadata: { bookingId: 'b1' } } } }) as unknown as Stripe.Event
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
      where: { paymentIntentId: 'pi_1', status: 'PENDING' },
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
    expect(sendBookingConfirmationToGuest).toHaveBeenCalledTimes(1)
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
    ;(sendBookingConfirmationToGuest as jest.Mock).mockRejectedValue(new Error('resend down'))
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
    expect(sendBookingConfirmationToGuest).not.toHaveBeenCalled()
  })

  it('does not notify or email again when the booking was already confirmed by another event', async () => {
    const b = { ...pendingBooking(), status: 'CONFIRMED', paymentStatus: 'PAID' }
    const { world } = makeWorld(b)

    await processStripeEvent(succeeded('evt_9'))
    await new Promise((r) => setImmediate(r))

    expect(world.booking?.status).toBe('CONFIRMED')
    expect(mockNotify).not.toHaveBeenCalled()
    expect(sendBookingConfirmationToGuest).not.toHaveBeenCalled()
  })

  it('throws (rolling the event claim back) when no booking has that PaymentIntent', async () => {
    makeWorld(null)
    await expect(processStripeEvent(succeeded())).rejects.toThrow('Booking not found for paymentIntentId: pi_1')
  })

  it('propagates a notification failure so the transaction (and the claim) roll back', async () => {
    makeWorld(pendingBooking())
    mockNotify.mockRejectedValue(new Error('notify failed'))
    await expect(processStripeEvent(succeeded())).rejects.toThrow('notify failed')
  })
})

describe('processStripeEvent — payment_intent.payment_failed', () => {
  it('cancels a PENDING booking and releases whole-house blocks, with the claim in the same transaction', async () => {
    const { world, tx } = makeWorld(pendingBooking())

    await processStripeEvent(failed())

    expect(world.calls).toEqual(['claim', 'updateMany'])
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', status: 'PENDING' },
      data: { status: 'CANCELLED' },
    })
    expect(world.booking?.status).toBe('CANCELLED')
    expect(world.deleteMany).toHaveBeenCalledTimes(1)
  })

  it('leaves an already CONFIRMED booking untouched (stale failure event)', async () => {
    const b = { ...pendingBooking(), status: 'CONFIRMED', paymentStatus: 'PAID' }
    const { world } = makeWorld(b)

    await processStripeEvent(failed())

    expect(world.booking).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(world.deleteMany).not.toHaveBeenCalled()
  })

  it('is a no-op on a replayed event id', async () => {
    const { world, tx } = makeWorld(pendingBooking(), ['evt_2'])
    await processStripeEvent(failed('evt_2'))
    expect(tx.booking.updateMany).not.toHaveBeenCalled()
    expect(world.booking?.status).toBe('PENDING')
  })

  it('ignores an event without bookingId metadata', async () => {
    const { world } = makeWorld(pendingBooking())
    const evt = { id: 'evt_3', type: 'payment_intent.payment_failed', data: { object: { id: 'pi_1', metadata: {} } } } as unknown as Stripe.Event
    await processStripeEvent(evt)
    expect(world.booking?.status).toBe('PENDING')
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
