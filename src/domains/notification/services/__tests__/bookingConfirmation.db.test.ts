/**
 * @jest-environment node
 *
 * The booking confirmation email, from the real payment paths to booking_messages, against a real
 * Postgres with Resend and Stripe faked at their clients. Runs only against the throwaway database
 * on localhost:55432; skipped everywhere else.
 */
import type Stripe from 'stripe'

const mockRun = `cnf${Date.now().toString(36)}`
type Payload = { to: string; subject: string }
type Options = { idempotencyKey?: string }
const send = jest.fn()

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send } })) }))
jest.mock('stripe', () =>
  jest.fn(() => ({ paymentIntents: { retrieve: async (id: string) => ({ id, latest_charge: null }) } })),
)
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next-intl', () => ({
  createTranslator: ({ locale }: { locale: string }) =>
    Object.assign((key: string) => `${locale}:${key}`, { rich: (key: string) => key }),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const onThrowawayDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '')
const suite = onThrowawayDb ? describe : describe.skip

/* eslint-disable @typescript-eslint/no-require-imports */
const load = () => ({
  db: (require('@/shared/lib/db') as typeof import('@/shared/lib/db')).db,
  service: require('../guestMessageService') as typeof import('../guestMessageService'),
  payments: require('@/domains/payment/services/paymentService') as typeof import('@/domains/payment/services/paymentService'),
  reservations: require('@/domains/booking/services/reservationService') as typeof import('@/domains/booking/services/reservationService'),
})

suite('booking confirmation email (real database)', () => {
  let m: ReturnType<typeof load>
  let ownerId = ''
  let propertyId = ''
  let n = 0

  const MINUTE = 60_000
  const ok = async () => ({ data: { id: 'email' }, error: null })
  const forbidden = async () => ({
    data: null,
    error: { statusCode: 403, name: 'validation_error', message: 'only your own address' },
  })
  /** Answers the guest's emails with `guest` and every other one with success. */
  const answerGuests = (guest: () => Promise<unknown>) =>
    send.mockImplementation((payload: Payload) => (payload.to.startsWith('guest') ? guest() : ok()))
  const toGuest = (email: string) =>
    (send.mock.calls as unknown as [Payload, Options][]).filter(([payload]) => payload.to === email)
  const later = (minutes: number) => new Date(Date.now() + minutes * MINUTE)

  async function booking(data: Record<string, unknown> = {}) {
    n += 1
    return m.db.booking.create({
      data: {
        propertyId,
        confirmationCode: `${mockRun}-${n}`,
        guestName: 'Ana',
        guestEmail: `guest${n}@${mockRun}.test`,
        guestLocale: 'es',
        guestCount: 2,
        checkIn: new Date('2030-06-10T00:00:00Z'),
        checkOut: new Date('2030-06-14T00:00:00Z'),
        nights: 4,
        pricePerNight: 100,
        totalPrice: 400,
        paymentIntentId: `pi_${mockRun}_${n}`,
        expiresAt: new Date(Date.now() + 60 * MINUTE),
        ...data,
      },
    })
  }

  const webhook = (b: { id: string; paymentIntentId: string | null }, eventId = 'evt') =>
    m.payments.processStripeEvent({
      id: `${eventId}_${b.paymentIntentId}`,
      type: 'payment_intent.succeeded',
      data: {
        object: {
          id: b.paymentIntentId,
          status: 'succeeded',
          amount: 40000,
          currency: 'eur',
          metadata: { bookingId: b.id },
          latest_charge: null,
        },
      },
    } as unknown as Stripe.Event)

  const rows = (bookingId: string) =>
    m.db.bookingMessage.findMany({
      where: { bookingId, kind: 'BOOKING_CONFIRMATION' },
      orderBy: { createdAt: 'asc' },
    })
  const trigger = `reject_msg_${mockRun}`
  /** Every insert of a message for this booking fails, as a broken table would */
  async function rejectMessages(bookingId: string) {
    await m.db.$executeRawUnsafe(
      `CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'messages down'; END $$`,
    )
    await m.db.$executeRawUnsafe(
      `CREATE TRIGGER ${trigger} BEFORE INSERT ON booking_messages FOR EACH ROW WHEN (NEW."bookingId" = '${bookingId.replace(/\W/g, '')}') EXECUTE FUNCTION ${trigger}()`,
    )
  }
  async function acceptMessages() {
    await m.db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON booking_messages`)
    await m.db.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${trigger}()`)
  }
  const marks = (id: string) => m.db.processedStripeEvent.count({ where: { id: `confirmation-due:${id}` } })
  const stored = (id: string) => m.db.booking.findUniqueOrThrow({ where: { id } })
  const sweep = (id: string, now = new Date()) => m.service.sendDueConfirmations({ bookingIds: [id], now })

  beforeAll(async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_x'
    process.env.AUTH_SECRET = 'test-secret'
    m = load()
    ownerId = (await m.db.user.create({ data: { email: `host@${mockRun}.test`, role: 'OWNER' } })).id
    propertyId = (
      await m.db.property.create({
        data: {
          ownerId,
          title: 'Casa Alfama',
          slug: mockRun,
          description: 'Test property',
          address: 'Rua 1',
          city: 'Lisboa',
          pricePerNight: 100,
          status: 'ACTIVE',
        },
      })
    ).id
  })

  beforeEach(() => {
    process.env.RESEND_API_KEY = 're_test'
    process.env.RESEND_FROM_EMAIL = 'from@x.pt'
    send.mockReset().mockImplementation(ok)
  })

  afterAll(async () => {
    // Prisma reads an undefined filter as "every row"
    if (!ownerId || !propertyId) return
    await acceptMessages()
    await m.db.notification.deleteMany({ where: { userId: ownerId } })
    const own = await m.db.booking.findMany({ where: { propertyId }, select: { id: true } })
    await m.db.processedStripeEvent.deleteMany({ where: { id: { in: own.map((b) => `confirmation-due:${b.id}`) } } })
    await m.db.invoiceAttempt.deleteMany({ where: { invoice: { booking: { propertyId } } } })
    await m.db.invoice.deleteMany({ where: { booking: { propertyId } } })
    await m.db.booking.deleteMany({ where: { propertyId } })
    await m.db.property.delete({ where: { id: propertyId } })
    await m.db.user.delete({ where: { id: ownerId } })
    await m.db.processedStripeEvent.deleteMany({ where: { id: { contains: mockRun } } })
    await m.db.$disconnect()
  })

  it('goes out once, in the guest language, right after the payment confirms', async () => {
    const b = await booking()
    await webhook(b)
    await webhook(b) // the same event again
    await webhook(b, 'evt2') // another event for the same payment

    expect(toGuest(b.guestEmail)).toHaveLength(1)
    const [payload, options] = toGuest(b.guestEmail)[0]
    expect(payload.subject).toBe('es:bookingConfirmation.subject')
    expect(options.idempotencyKey).toMatch(/^booking-message\//)
    expect(await rows(b.id)).toEqual([
      expect.objectContaining({ trigger: 'AUTO', status: 'SENT', attempts: 1, sentAt: expect.any(Date) }),
    ])
  })

  it('is never sent twice when the webhook and the sweep run at once', async () => {
    for (let round = 0; round < 8; round++) {
      const b = await booking()
      await Promise.all([webhook(b), sweep(b.id), sweep(b.id), webhook(b, 'evt2')])
      await sweep(b.id, later(600))
      expect(toGuest(b.guestEmail)).toHaveLength(1)
      expect(await rows(b.id)).toHaveLength(1)
    }
  })

  const broken = async () => ({ data: null, error: { statusCode: 500, name: 'internal_server_error', message: 'x' } })

  it('keeps the payment confirmed when Resend fails, retries within the bounds, and says why', async () => {
    answerGuests(broken)
    const b = await booking()
    await expect(webhook(b)).resolves.toBeUndefined()

    expect(await stored(b.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect((await rows(b.id))[0]).toMatchObject({
      status: 'FAILED',
      failureReason: 'PROVIDER_ERROR',
      sentAt: null,
      attempts: 1,
    })

    expect(await sweep(b.id, later(1))).toEqual({ sent: 0, failed: 0 }) // still backing off
    let minutes = 0
    for (let i = 0; i < 8; i++) await sweep(b.id, later((minutes += 400)))
    expect(toGuest(b.guestEmail)).toHaveLength(5)
    expect((await rows(b.id))[0]).toMatchObject({ status: 'FAILED', attempts: 5 })
  })

  it.each([
    ['an unverified domain', 'SENDER_NOT_VERIFIED'],
    ['a missing key', 'NOT_CONFIGURED'],
  ])('retries %s every six hours without using up the attempts, then delivers', async (_name, reason) => {
    const fix = () => {
      process.env.RESEND_API_KEY = 're_test'
      answerGuests(ok)
    }
    if (reason === 'NOT_CONFIGURED') delete process.env.RESEND_API_KEY
    else answerGuests(forbidden)
    const b = await booking()
    await webhook(b)
    let minutes = 0
    for (let i = 0; i < 8; i++) await sweep(b.id, later((minutes += 400)))

    expect((await rows(b.id))[0]).toMatchObject({ status: 'FAILED', failureReason: reason, attempts: 0 })
    fix()
    const before = toGuest(b.guestEmail).length
    expect(await sweep(b.id, later(minutes + 300))).toEqual({ sent: 0, failed: 0 })
    expect(await sweep(b.id, later(minutes + 361))).toEqual({ sent: 1, failed: 0 })
    expect(toGuest(b.guestEmail)).toHaveLength(before + 1)
  })

  it('never delivers a pending confirmation once the stay is over', async () => {
    answerGuests(forbidden)
    const b = await booking()
    await webhook(b)
    answerGuests(ok)

    await sweep(b.id, new Date('2030-06-15T09:00:00Z'))
    expect(toGuest(b.guestEmail)).toHaveLength(1)
  })

  it('confirms the payment when messages cannot be written, and the sweep queues and sends it later', async () => {
    const b = await booking()
    await rejectMessages(b.id)
    try {
      await expect(webhook(b)).resolves.toBeUndefined()
      expect(await stored(b.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
      expect(await rows(b.id)).toEqual([])
      expect(await marks(b.id)).toBe(1)
      expect(toGuest(b.guestEmail)).toEqual([])
      expect(await sweep(b.id)).toEqual({ sent: 0, failed: 0 })
    } finally {
      await acceptMessages()
    }

    expect(await sweep(b.id)).toEqual({ sent: 1, failed: 0 })
    await sweep(b.id, later(600))
    expect(toGuest(b.guestEmail)).toHaveLength(1)
  })

  it('is delivered by a later sweep once Resend accepts it', async () => {
    answerGuests(broken)
    const b = await booking()
    await webhook(b)
    answerGuests(ok)

    expect(await sweep(b.id, later(11))).toEqual({ sent: 1, failed: 0 })
    await sweep(b.id, later(600))
    expect(toGuest(b.guestEmail)).toHaveLength(2)
    expect((await rows(b.id))[0]).toMatchObject({ status: 'SENT', attempts: 2, failureReason: null })
  })

  it('does not fail the webhook when Resend throws', async () => {
    const thrown = await booking()
    answerGuests(async () => {
      throw new Error('socket hang up')
    })
    await expect(webhook(thrown)).resolves.toBeUndefined()
    expect(await stored(thrown.id)).toMatchObject({ status: 'CONFIRMED' })
    expect((await rows(thrown.id))[0]).toMatchObject({ status: 'FAILED' })
  })

  it('waits about five seconds for emails at most and leaves the rest to a later run, sending once', async () => {
    const slow = await booking()
    answerGuests(() => new Promise(() => {}))
    const started = Date.now()
    await expect(webhook(slow)).resolves.toBeUndefined()

    expect(Date.now() - started).toBeLessThan(7_000)
    expect(await stored(slow.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect((await rows(slow.id))[0]).toMatchObject({ status: 'PENDING' })
    // Still claimed: a run that overlaps the slow send does not send again
    await sweep(slow.id)
    expect(toGuest(slow.guestEmail)).toHaveLength(1)
    // The abandoned attempt gives up by itself
    await new Promise((resolve) => setTimeout(resolve, 6_000))
    expect((await rows(slow.id))[0]).toMatchObject({ status: 'FAILED', failureReason: 'TIMEOUT' })
  }, 30_000)

  it('is sent once for a free booking', async () => {
    const b = await booking({ totalPrice: 0, pricePerNight: 0, paymentIntentId: null })
    await m.payments.createCheckoutSession(b.id, 'http://ok', 'http://no', true)
    await sweep(b.id, later(600))

    expect(await stored(b.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    expect(toGuest(b.guestEmail)).toHaveLength(1)
    expect((await rows(b.id))[0]).toMatchObject({ status: 'SENT' })
  })

  it.each(['PAID', 'UNPAID'] as const)('is not sent or recorded for a manual %s booking', async (paymentStatus) => {
    const email = `guest-manual-${paymentStatus}@${mockRun}.test`
    const created = await m.reservations.createManualBooking({
      propertyId,
      guestName: 'Manual Guest',
      guestEmail: email,
      guestCount: 1,
      checkIn: new Date(`2031-0${paymentStatus === 'PAID' ? 3 : 4}-10T00:00:00Z`),
      checkOut: new Date(`2031-0${paymentStatus === 'PAID' ? 3 : 4}-12T00:00:00Z`),
      pricePerNight: 100,
      cleaningFee: 0,
      securityDeposit: 0,
      paymentStatus,
      children: 0,
    })

    await sweep(created.id, later(600))
    expect(toGuest(email)).toEqual([])
    expect(await rows(created.id)).toEqual([])
  })

  it('never emails a booking confirmed before this feature: no record, no send', async () => {
    const old = await booking({ status: 'CONFIRMED', paymentStatus: 'PAID' })

    await m.service.sendDueConfirmations({ now: later(600) })
    await webhook(old) // Stripe redelivering its payment
    await sweep(old.id, later(1200))

    expect(toGuest(old.guestEmail)).toEqual([])
    expect(await rows(old.id)).toEqual([])
    expect(await m.service.resendGuestEmail(old.id, 'BOOKING_CONFIRMATION')).toEqual({
      ok: false,
      code: 'NOT_APPLICABLE',
    })
  })

  it('is picked up by the sweep when the run that confirmed died before queueing', async () => {
    const b = await booking({ status: 'CONFIRMED', paymentStatus: 'PAID' })
    await m.db.$transaction((tx) => m.service.markConfirmationOwed(tx, b.id))

    expect(await sweep(b.id)).toEqual({ sent: 1, failed: 0 })
    expect(toGuest(b.guestEmail)).toHaveLength(1)
  })

  it.each([
    ['cancelled', { status: 'CANCELLED' as const }, 'CANCELLED'],
    ['refunded', { paymentStatus: 'REFUNDED' as const }, 'REFUNDED'],
  ])('is no longer retried or resent once the booking is %s', async (_name, data, code) => {
    answerGuests(forbidden)
    const b = await booking()
    await webhook(b)
    await m.db.booking.update({ where: { id: b.id }, data })
    answerGuests(ok)

    await sweep(b.id, later(600))
    expect(await m.service.resendGuestEmail(b.id, 'BOOKING_CONFIRMATION')).toEqual({ ok: false, code })
    expect(toGuest(b.guestEmail)).toHaveLength(1)
  })

  it('can be resent by the host, a double click sending only one', async () => {
    answerGuests(forbidden)
    const b = await booking()
    await webhook(b)

    expect(await m.service.resendGuestEmail(b.id, 'BOOKING_CONFIRMATION')).toEqual({
      ok: false,
      code: 'SEND_FAILED',
      reason: 'SENDER_NOT_VERIFIED',
    })
    answerGuests(ok)
    const results = await Promise.all([
      m.service.resendGuestEmail(b.id, 'BOOKING_CONFIRMATION'),
      m.service.resendGuestEmail(b.id, 'BOOKING_CONFIRMATION'),
    ])

    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(toGuest(b.guestEmail)).toHaveLength(3)
    // The queued retry knows the host already delivered it
    await sweep(b.id, later(600))
    expect(toGuest(b.guestEmail)).toHaveLength(3)
  })

  it('resends a failed reminder only on the eve, and a failed review only after the stay', async () => {
    const eve = new Date('2030-06-09T09:00:00Z')
    const b = await booking({ status: 'CONFIRMED', paymentStatus: 'UNPAID' })
    answerGuests(forbidden)
    expect(await m.service.sendGuestReminder(b.id, eve)).toBe('failed')
    answerGuests(ok)

    const resend = (kind: 'CHECK_IN_REMINDER' | 'REVIEW_INVITATION', now: Date) =>
      m.service.resendGuestEmail(b.id, kind, now)
    expect(await resend('CHECK_IN_REMINDER', new Date('2030-06-10T09:00:00Z'))).toEqual({
      ok: false,
      code: 'NOT_APPLICABLE',
    })
    expect(await resend('REVIEW_INVITATION', eve)).toEqual({ ok: false, code: 'NOT_APPLICABLE' })
    expect((await resend('CHECK_IN_REMINDER', eve)).ok).toBe(true)
    expect(toGuest(b.guestEmail)).toHaveLength(2)

    await m.db.booking.update({ where: { id: b.id }, data: { status: 'COMPLETED' } })
    const after = new Date('2030-06-15T09:00:00Z')
    answerGuests(forbidden)
    expect(await m.service.sendReviewInvitation(b.id, after)).toBe('failed')
    answerGuests(ok)
    expect((await resend('REVIEW_INVITATION', after)).ok).toBe(true)
  })
})
