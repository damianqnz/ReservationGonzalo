/**
 * @jest-environment node
 *
 * Coupon / checkout / webhook races against a real Postgres, with Stripe faked at the client.
 * Runs only against the throwaway database on localhost:55432; skipped everywhere else.
 */
import type Stripe from 'stripe'
import { NextRequest } from 'next/server'

type Intent = { id: string; status: string; amount: number; currency: string; client_secret: string; metadata: Record<string, string>; latest_charge: null }
type Method = 'create' | 'retrieve' | 'update' | 'cancel'

const mockRun = `race${Date.now().toString(36)}`
const mockIntents = new Map<string, Intent>()
const mockHooks: Partial<Record<Method, () => Promise<void>>> = {}
let mockJitter = 0
let mockSequence = 0
let mockChargeForbidden = false
let mockBeforeApply: (() => Promise<void>) | undefined

/** Runs a one-shot hook (to force an ordering) or a random delay (to shuffle it). */
async function mockStep(method: Method) {
  const hook = mockHooks[method]
  delete mockHooks[method]
  if (hook) await hook()
  else if (mockJitter) await new Promise((resolve) => setTimeout(resolve, Math.random() * mockJitter))
}
const mockIntent = (id: string) => {
  const intent = mockIntents.get(id)
  if (!intent) throw Object.assign(new Error('No such payment_intent'), { code: 'resource_missing' })
  return intent
}
const mockUnsettled = (intent: Intent) => {
  if (['succeeded', 'processing', 'canceled'].includes(intent.status)) throw new Error(`PaymentIntent is ${intent.status}`)
}

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('stripe', () =>
  jest.fn(() => ({
    paymentIntents: {
      create: async (params: { amount: number; currency: string; metadata: Record<string, string> }) => {
        await mockStep('create')
        const id = `pi_${mockRun}_${++mockSequence}`
        const intent = { ...params, id, status: 'requires_payment_method', client_secret: `${id}_secret`, latest_charge: null }
        mockIntents.set(id, intent)
        return { ...intent }
      },
      retrieve: async (id: string, options?: { expand: string[] }) => {
        await mockStep('retrieve')
        if (options && mockChargeForbidden) throw Object.assign(new Error('not permitted'), { type: 'StripePermissionError' })
        return { ...mockIntent(id) }
      },
      update: async (id: string, params: { amount: number }) => {
        await mockStep('update')
        const intent = mockIntent(id)
        mockUnsettled(intent)
        intent.amount = params.amount
        return { ...intent }
      },
      cancel: async (id: string) => {
        await mockStep('cancel')
        const intent = mockIntent(id)
        mockUnsettled(intent)
        intent.status = 'canceled'
        return { ...intent }
      },
    },
  })),
)
jest.mock('@/domains/pricing/services/couponService', () => {
  const actual = jest.requireActual('@/domains/pricing/services/couponService')
  return {
    ...actual,
    applyCoupon: async (...args: unknown[]) => {
      const hook = mockBeforeApply
      mockBeforeApply = undefined
      await hook?.()
      return actual.applyCoupon(...args)
    },
  }
})
const mockAlerts: string[] = []
jest.mock('@/domains/notification/services/notificationService', () => ({
  createNotification: jest.fn(),
  notifyAllOwnerAdmins: jest.fn(async (alert: { data: { paymentIntentId: string } }) => {
    mockAlerts.push(alert.data.paymentIntentId)
  }),
}))
jest.mock('@/domains/notification/services/emailService', () => ({
  EMAIL_BOOKING_SELECT: { id: true },
  sendBookingConfirmationToGuest: jest.fn(),
  sendNewBookingNotificationToOwner: jest.fn(),
  sendUnexpectedPaymentToOwner: jest.fn(),
}))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))

const describeDb = /@localhost:55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip
const ROUNDS = 60

describeDb('payment races on a real database', () => {
  let db: typeof import('@/shared/lib/db').db
  let payments: typeof import('../paymentService')
  let applyRoute: typeof import('@/app/api/coupons/apply/route')
  let intents: typeof import('../paymentIntentService')
  let reservations: typeof import('@/domains/booking/services/reservationService')
  let ownerId: string
  let propertyId: string
  const coupons: { id: string; code: string }[] = []

  beforeAll(async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_x'
    ;({ db } = await import('@/shared/lib/db'))
    payments = await import('../paymentService')
    applyRoute = await import('@/app/api/coupons/apply/route')
    intents = await import('../paymentIntentService')
    reservations = await import('@/domains/booking/services/reservationService')
    ownerId = (await db.user.create({ data: { email: `${mockRun}@race.test`, role: 'OWNER' } })).id
    propertyId = (
      await db.property.create({
        data: { ownerId, title: 'Race', slug: mockRun, description: 'race', address: 'x', city: 'Lisboa', pricePerNight: 100 },
      })
    ).id
    for (const discountValue of [20, 100]) {
      coupons.push(
        await db.coupon.create({
          data: { code: `${mockRun}-${discountValue}`.toUpperCase(), type: 'PERCENTAGE', discountValue },
        }),
      )
    }
  })

  afterAll(async () => {
    // Prisma reads an undefined filter as "every row"
    if (!ownerId || !propertyId) return
    await db.couponUsage.deleteMany({ where: { booking: { propertyId } } })
    await db.invoiceAttempt.deleteMany({ where: { invoice: { booking: { propertyId } } } })
    await db.invoice.deleteMany({ where: { booking: { propertyId } } })
    const own = await db.booking.findMany({ where: { propertyId }, select: { id: true } })
    await db.processedStripeEvent.deleteMany({ where: { id: { in: own.map((b) => `confirmation-due:${b.id}`) } } })
    await db.booking.deleteMany({ where: { propertyId } })
    await db.coupon.deleteMany({ where: { id: { in: coupons.map((c) => c.id) } } })
    await db.property.deleteMany({ where: { id: propertyId } })
    await db.user.deleteMany({ where: { id: ownerId } })
    await db.processedStripeEvent.deleteMany({ where: { id: { contains: mockRun } } })
    await db.$disconnect()
  })

  beforeEach(() => {
    mockJitter = 0
    mockChargeForbidden = false
    mockBeforeApply = undefined
    mockAlerts.length = 0
    for (const key of Object.keys(mockHooks) as Method[]) delete mockHooks[key]
  })

  /** A €100 hold, by default with an open PaymentIntent for the full price. */
  async function hold(withIntent = true) {
    const paymentIntentId = withIntent ? `pi_${mockRun}_${++mockSequence}` : null
    const booking = await db.booking.create({
      data: {
        confirmationCode: `${mockRun}-${++mockSequence}`,
        propertyId,
        guestName: 'Ana',
        guestCount: 1,
        guestEmail: `${mockRun}@race.test`,
        checkIn: new Date('2030-01-01'),
        checkOut: new Date('2030-01-03'),
        nights: 2,
        pricePerNight: 50,
        totalPrice: 100,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        paymentIntentId,
      },
    })
    if (paymentIntentId) {
      mockIntents.set(paymentIntentId, {
        id: paymentIntentId,
        status: 'requires_payment_method',
        amount: 10000,
        currency: 'eur',
        client_secret: `${paymentIntentId}_secret`,
        metadata: { bookingId: booking.id },
        latest_charge: null,
      })
    }
    return { id: booking.id, paymentIntentId }
  }

  const apply = (bookingId: string, coupon = 0) =>
    applyRoute.POST(
      new NextRequest('http://localhost/api/coupons/apply', {
        method: 'POST',
        body: JSON.stringify({ code: coupons[coupon].code, bookingId }),
      }),
    )
  const checkout = (bookingId: string) => payments.createCheckoutSession(bookingId, 'http://ok', 'http://no')
  const stored = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, include: { couponUsage: true } })
  const succeeded = (eventId: string, intent: Intent) =>
    payments.processStripeEvent({
      id: `${eventId}_${mockRun}_${intent.id}`,
      type: 'payment_intent.succeeded',
      data: { object: { ...intent } },
    } as unknown as Stripe.Event)
  const ageCoupon = (bookingId: string) =>
    db.couponUsage.update({ where: { bookingId }, data: { usedAt: new Date(Date.now() - 10 * 60 * 1000) } })

  async function expectPayableAmountMatches(bookingId: string) {
    const booking = await stored(bookingId)
    const price = Math.round((booking.totalPrice - (booking.discountAmount ?? 0)) * 100)
    const payable = [...mockIntents.values()].filter(
      (i) => i.status !== 'canceled' && (i.metadata.bookingId === bookingId),
    )
    // None may be left after a rollback; a free booking must have none
    expect(payable.map((i) => i.amount).filter((amount) => amount !== price || price === 0)).toEqual([])
  }

  describe('coupon against checkout (a)', () => {
    it('coupon applied after checkout read the booking: the amount stays discounted', async () => {
      const { id, paymentIntentId } = await hold()
      mockHooks.retrieve = async () => {
        expect((await apply(id)).status).toBe(200)
      }
      await checkout(id)
      expect(mockIntents.get(paymentIntentId!)!.amount).toBe(8000)
      await expectPayableAmountMatches(id)
    })

    it('coupon applied while checkout creates the first PaymentIntent', async () => {
      const { id } = await hold(false)
      mockHooks.create = async () => {
        expect((await apply(id)).status).toBe(200)
      }
      await checkout(id)
      await expectPayableAmountMatches(id)
    })

    it('checkout running while the coupon moves the amount', async () => {
      const { id } = await hold()
      mockHooks.update = async () => {
        await checkout(id)
      }
      expect((await apply(id)).status).toBe(200)
      await expectPayableAmountMatches(id)
    })

    it('a rolled back coupon leaves no discounted amount that checkout copied', async () => {
      const { id } = await hold()
      mockHooks.update = async () => {
        await checkout(id)
        throw new Error('stripe down')
      }
      expect((await apply(id)).status).toBe(502)
      expect((await stored(id)).discountAmount).toBe(0)
      await expectPayableAmountMatches(id)
    })

    it('keeps the coupon when the payment already succeeded at the discounted amount', async () => {
      const { id, paymentIntentId } = await hold()
      mockHooks.retrieve = async () => {
        Object.assign(mockIntents.get(paymentIntentId!)!, { amount: 8000, status: 'succeeded' })
      }
      expect((await apply(id)).status).toBe(200)
      expect((await stored(id)).discountAmount).toBe(20)
    })

    it('never confirms for free a booking whose 100% coupon was rolled back meanwhile', async () => {
      const { id } = await hold()
      let resume!: () => void
      let session!: Promise<PromiseSettledResult<unknown>[]>
      mockHooks.cancel = async () => {
        await new Promise<void>((reached) => {
          mockHooks.retrieve = () =>
            new Promise<void>((release) => {
              resume = release
              reached()
            })
          session = Promise.allSettled([payments.createCheckoutSession(id, 'http://ok', 'http://no', true)])
        })
        throw new Error('stripe down')
      }
      expect((await apply(id, 1)).status).toBe(502)
      resume()
      expect((await session)[0].status).toBe('rejected')
      expect(await stored(id)).toMatchObject({ status: 'PENDING', paymentStatus: 'UNPAID', discountAmount: 0 })
    })

    it.each([
      ['an existing PaymentIntent', true, 0],
      ['a first PaymentIntent', false, 0],
      ['a free coupon', true, 1],
    ])('concurrently, many times, with %s', async (_label, withIntent, coupon) => {
      mockJitter = 8
      for (let round = 0; round < ROUNDS; round++) {
        const { id } = await hold(withIntent)
        const later = () => new Promise((resolve) => setTimeout(resolve, Math.random() * 25))
        const [, applied] = await Promise.all([
          Promise.allSettled([checkout(id)]),
          later().then(() => apply(id, coupon)),
          later().then(() => Promise.allSettled([checkout(id)])),
        ])
        const booking = await stored(id)
        // The free coupon may lose to checkout voiding the PaymentIntent: it is then rolled back whole
        if (coupon === 0) expect(applied.status).toBe(200)
        if (applied.status === 200) expect(booking.couponUsage).not.toBeNull()
        else expect(booking).toMatchObject({ discountAmount: 0, couponUsage: null, status: 'PENDING' })
        await expectPayableAmountMatches(id)
      }
    }, 120_000)
  })

  describe('webhook inside a coupon rollback (b)', () => {
    /** The guest pays the full price just before the coupon tries to move it. */
    async function paidDuringApply() {
      const { id, paymentIntentId } = await hold()
      const intent = mockIntents.get(paymentIntentId!)!
      let delivery: PromiseSettledResult<void> | undefined
      mockHooks.retrieve = async () => {
        intent.status = 'succeeded'
        ;[delivery] = await Promise.allSettled([succeeded('evt', intent)])
      }
      const response = await apply(id)
      return { id, intent, response, delivery: delivery! }
    }

    it('raises no alert, and the redelivery confirms the booking at full price', async () => {
      const { id, intent, response, delivery } = await paidDuringApply()

      expect(response.status).toBe(409)
      expect(delivery.status).toBe('rejected')
      expect(mockAlerts).toEqual([])
      await succeeded('evt', intent)
      expect(await stored(id)).toMatchObject({ status: 'CONFIRMED', discountAmount: 0 })
      expect(mockAlerts).toEqual([])
    })

    it('a payment of the discounted amount confirms, and the failing update keeps the coupon', async () => {
      const { id, paymentIntentId } = await hold()
      mockHooks.update = async () => {
        const intent = mockIntents.get(paymentIntentId!)!
        Object.assign(intent, { amount: 8000, status: 'succeeded' })
        await succeeded('evt', intent)
        throw new Error('timeout')
      }
      await apply(id)
      expect(await stored(id)).toMatchObject({ status: 'CONFIRMED', discountAmount: 20 })
      expect((await stored(id)).couponUsage).not.toBeNull()
      expect(mockAlerts).toEqual([])
    })

    it('concurrently, many times: no alert and every booking ends confirmed', async () => {
      mockJitter = 8
      for (let round = 0; round < ROUNDS; round++) {
        const { id, paymentIntentId } = await hold()
        const intent = mockIntents.get(paymentIntentId!)!
        // The coupon update always fails once the money is taken
        const pay = async () => {
          await new Promise((resolve) => setTimeout(resolve, Math.random() * 30))
          if (intent.amount !== 10000) return
          intent.status = 'succeeded'
          await succeeded('evt', intent)
        }
        await Promise.allSettled([apply(id), pay()])
        if (intent.status !== 'succeeded') continue
        await succeeded('evt', intent)
        expect((await stored(id)).status).toBe('CONFIRMED')
      }
      expect(mockAlerts).toEqual([])
    }, 120_000)

    it('a real mismatch still alerts once', async () => {
      const { id, paymentIntentId } = await hold()
      const intent = mockIntents.get(paymentIntentId!)!
      Object.assign(intent, { status: 'succeeded', amount: 100 })
      await succeeded('evt_1', intent)
      await succeeded('evt_2', intent)
      expect((await stored(id)).status).toBe('PENDING')
      expect(mockAlerts).toEqual([paymentIntentId])
    })

    it('a mismatch on a fresh coupon is retried, and alerts once when the coupon has settled', async () => {
      const { id, paymentIntentId } = await hold()
      expect((await apply(id)).status).toBe(200)
      const intent = mockIntents.get(paymentIntentId!)!
      Object.assign(intent, { status: 'succeeded', amount: 10000 })

      await expect(succeeded('evt', intent)).rejects.toThrow()
      expect(mockAlerts).toEqual([])

      await ageCoupon(id)
      await succeeded('evt', intent)
      await succeeded('evt_2', intent)
      expect((await stored(id)).status).toBe('PENDING')
      expect(mockAlerts).toEqual([paymentIntentId])
    })
  })

  const sleep = (max: number) => new Promise((resolve) => setTimeout(resolve, Math.random() * max))
  /** Only rows expired in the year 2000 match this run, so the sweep never touches anyone else's. */
  const sweep = () => payments.releaseAbandonedHolds(new Date('2000-01-02'))
  const expire = (id: string) =>
    db.booking.updateMany({ where: { id }, data: { expiresAt: new Date('2000-01-01') } })
  async function hostCancel(id: string) {
    const voided = await intents.voidPaymentForCancellation(id)
    await reservations.updateReservation(id, { status: 'CANCELLED' }, voided)
  }
  const pay = (intent: Intent) => {
    if (intent.status === 'requires_payment_method') intent.status = 'succeeded'
  }

  describe('writes are conditional on what was read (L10)', () => {
    it.each([['20%', 0], ['100%', 1]])(
      'a payment confirmed between %s coupon validation and apply keeps the full price',
      async (_label, coupon) => {
        const { id, paymentIntentId } = await hold()
        const intent = mockIntents.get(paymentIntentId!)!
        const { currentUses } = await db.coupon.findUniqueOrThrow({ where: { id: coupons[coupon].id } })
        mockBeforeApply = async () => {
          pay(intent)
          await succeeded('evt', intent)
        }

        const response = await apply(id, coupon)

        expect(response.status).toBe(409)
        expect(await response.json()).toMatchObject({ code: 'BOOKING_NOT_PAYABLE' })
        expect(await stored(id)).toMatchObject({ status: 'CONFIRMED', discountAmount: 0, couponUsage: null })
        expect((await db.coupon.findUniqueOrThrow({ where: { id: coupons[coupon].id } })).currentUses).toBe(currentUses)
        expect(mockAlerts).toEqual([])
      },
    )

    it('a host cancel between coupon validation and apply consumes no coupon', async () => {
      const { id } = await hold()
      mockBeforeApply = () => hostCancel(id)

      expect((await apply(id)).status).toBe(409)
      expect(await stored(id)).toMatchObject({ status: 'CANCELLED', discountAmount: 0, couponUsage: null })
    })

    /** Holds an uncommitted price change, so the confirmation reads the old price and writes after the new one. */
    async function priceChangesUnderConfirmation(discountAmount: number, amount: number) {
      const { id, paymentIntentId } = await hold()
      await db.booking.update({ where: { id }, data: { discountAmount: 100 - 80 } })
      const intent = mockIntents.get(paymentIntentId!)!
      Object.assign(intent, { status: 'succeeded', amount })
      let delivery!: Promise<PromiseSettledResult<void>[]>
      await db.$transaction(async (tx) => {
        await tx.booking.update({ where: { id }, data: { discountAmount } })
        delivery = Promise.allSettled([succeeded('evt', intent)])
        await new Promise((resolve) => setTimeout(resolve, 300))
      })
      expect((await delivery)[0].status).toBe('fulfilled')
      return { id, paymentIntentId }
    }

    it('never confirms a price that changed after it was compared', async () => {
      const { id, paymentIntentId } = await priceChangesUnderConfirmation(0, 8000)
      expect(await stored(id)).toMatchObject({ status: 'PENDING', discountAmount: 0 })
      expect(mockAlerts).toEqual([paymentIntentId])
    })

    it('confirms a payment that matches the price written while it was being confirmed', async () => {
      const { id } = await priceChangesUnderConfirmation(20.001, 8000)
      expect(await stored(id)).toMatchObject({ status: 'CONFIRMED', discountAmount: 20.001 })
      expect(mockAlerts).toEqual([])
    })

    it('a coupon update that times out while the guest pays the discounted amount, many times', async () => {
      mockJitter = 8
      for (let round = 0; round < ROUNDS; round++) {
        const { id, paymentIntentId } = await hold()
        const intent = mockIntents.get(paymentIntentId!)!
        let delivery: Promise<unknown> | undefined
        mockHooks.update = async () => {
          Object.assign(intent, { amount: 8000, status: 'succeeded' })
          delivery = Promise.allSettled([sleep(30).then(() => succeeded('evt', intent))])
          await sleep(30)
          throw new Error('timeout')
        }
        await apply(id)
        await delivery
        await Promise.allSettled([succeeded('evt', intent)])
        const booking = await stored(id)
        // The money taken is the discounted price: the coupon stands and nothing is flagged
        expect(booking).toMatchObject({ status: 'CONFIRMED', discountAmount: 20 })
      }
      expect(mockAlerts).toEqual([])
    }, 120_000)

    it('when the coupon update and the restore both fail, no secret carries the stale amount', async () => {
      const { id, paymentIntentId } = await hold()
      const intent = mockIntents.get(paymentIntentId!)!
      const down = async () => {
        throw new Error('stripe down')
      }
      mockHooks.update = async () => {
        intent.amount = 8000
        mockHooks.update = down
        throw new Error('timeout')
      }
      expect((await apply(id)).status).toBe(502)
      expect(intent.amount).toBe(8000)

      mockHooks.update = down
      await expect(checkout(id)).rejects.toThrow('stripe down')
      await checkout(id)
      expect(intent.amount).toBe(10000)
    })
  })

  describe('a Stripe key that may not read charges', () => {
    it('the success webhook still confirms a matching payment', async () => {
      const { id, paymentIntentId } = await hold()
      const intent = mockIntents.get(paymentIntentId!)!
      pay(intent)
      mockChargeForbidden = true
      await succeeded('evt', intent)
      expect((await stored(id)).status).toBe('CONFIRMED')
    })

    it('the sweep still confirms a matching payment', async () => {
      const { id, paymentIntentId } = await hold()
      pay(mockIntents.get(paymentIntentId!)!)
      await expire(id)
      mockChargeForbidden = true
      await sweep()
      expect((await stored(id)).status).toBe('CONFIRMED')
    })

    it('the host cancel stays refused', async () => {
      const { id } = await hold()
      mockChargeForbidden = true
      await expect(hostCancel(id)).rejects.toMatchObject({ code: 'PAYMENT_UNVERIFIED' })
      expect((await stored(id)).status).toBe('PENDING')
    })
  })

  it('random coupons, reloads, payments, duplicates, host cancels and sweeps keep the books straight', async () => {
    mockJitter = 6
    const tally = { confirmed: 0, cancelled: 0, pending: 0, coupons: 0 }
    for (let round = 0; round < 320; round++) {
      const { id } = await hold(Math.random() < 0.8)
      const intentsOfBooking = () => [...mockIntents.values()].filter((i) => i.metadata.bookingId === id)
      const events: Promise<unknown>[] = []
      const guestPays = async () => {
        const open = intentsOfBooking().find((i) => i.status === 'requires_payment_method')
        if (!open) return
        pay(open)
        // Some webhooks are lost: the sweep or the redelivery finds the money
        if (Math.random() < 0.8) events.push(Promise.allSettled([succeeded('evt', open)]))
        if (Math.random() < 0.3) events.push(Promise.allSettled([succeeded('evt', open)]))
        if (Math.random() < 0.3) events.push(Promise.allSettled([succeeded('evt_dup', open)]))
      }
      const actions: (() => Promise<unknown>)[] = [
        () => apply(id, Math.random() < 0.7 ? 0 : 1),
        () => checkout(id),
        () => payments.createCheckoutSession(id, 'http://ok', 'http://no', true),
        guestPays,
      ]
      if (Math.random() < 0.3) actions.push(() => hostCancel(id))
      if (Math.random() < 0.3) actions.push(async () => (await expire(id), sweep()))
      await Promise.allSettled(
        actions.map((action) => (Math.random() < 0.85 ? sleep(40).then(action) : Promise.resolve())),
      )
      await Promise.all(events)

      // Settle: coupons stop being in flight, Stripe redelivers, the sweep runs
      mockJitter = 0
      await db.couponUsage.updateMany({ where: { bookingId: id }, data: { usedAt: new Date(0) } })
      for (const intent of intentsOfBooking().filter((i) => i.status === 'succeeded')) {
        await succeeded('evt', intent)
      }
      await expire(id)
      await sweep()
      mockJitter = 6

      const booking = await stored(id)
      const price = Math.round((booking.totalPrice - (booking.discountAmount ?? 0)) * 100)
      const paid = intentsOfBooking().filter((i) => i.status === 'succeeded')
      const context = { round, status: booking.status, discount: booking.discountAmount, intents: intentsOfBooking() }
      expect({ ...context, usage: !!booking.couponUsage }).toMatchObject({ usage: !!booking.discountAmount })
      if (booking.status === 'CONFIRMED') {
        const charged = paid.find((i) => i.id === booking.paymentIntentId && !mockAlerts.includes(i.id))?.amount ?? 0
        expect({ ...context, charged }).toMatchObject({ charged: price })
      }
      if (booking.status === 'CANCELLED') {
        const payable = intentsOfBooking().filter((i) => i.status !== 'canceled' && i.status !== 'succeeded')
        expect({ ...context, payable: payable.length }).toMatchObject({ payable: 0 })
      }
      for (const intent of paid) {
        // PAID is written by a confirmation only; the host may have cancelled the confirmed booking since
        const confirmed = booking.paymentStatus === 'PAID' && booking.paymentIntentId === intent.id
        const settled = mockAlerts.includes(intent.id) || confirmed
        expect({ ...context, paid: intent.id, settled }).toMatchObject({ settled: true })
      }

      tally[booking.status === 'CONFIRMED' ? 'confirmed' : booking.status === 'CANCELLED' ? 'cancelled' : 'pending']++
      if (booking.couponUsage) tally.coupons++
      await db.couponUsage.deleteMany({ where: { bookingId: id } })
      await db.processedStripeEvent.deleteMany({ where: { id: `confirmation-due:${id}` } })
      await db.invoice.deleteMany({ where: { bookingId: id } })
      await db.booking.deleteMany({ where: { id } })
    }
    // The mix really reaches every outcome
    for (const count of [tally.confirmed, tally.cancelled, tally.coupons]) expect(count).toBeGreaterThan(10)
    process.stdout.write(`random rounds: ${JSON.stringify(tally)}\n`)
  }, 240_000)
})
