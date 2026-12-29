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
      retrieve: async (id: string) => {
        await mockStep('retrieve')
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
  let ownerId: string
  let propertyId: string
  const coupons: { id: string; code: string }[] = []

  beforeAll(async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_x'
    ;({ db } = await import('@/shared/lib/db'))
    payments = await import('../paymentService')
    applyRoute = await import('@/app/api/coupons/apply/route')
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
    await db.booking.deleteMany({ where: { propertyId } })
    await db.coupon.deleteMany({ where: { id: { in: coupons.map((c) => c.id) } } })
    await db.property.deleteMany({ where: { id: propertyId } })
    await db.user.deleteMany({ where: { id: ownerId } })
    await db.processedStripeEvent.deleteMany({ where: { id: { contains: mockRun } } })
    await db.$disconnect()
  })

  beforeEach(() => {
    mockJitter = 0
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
})
