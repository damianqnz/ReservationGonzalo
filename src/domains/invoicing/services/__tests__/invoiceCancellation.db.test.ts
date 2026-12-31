/**
 * @jest-environment node
 *
 * Cancellations, refunds and reactivations against the invoice, on a real Postgres with InvoiceXpress
 * faked at `fetch` and Stripe at its client. Runs only against the throwaway database on
 * localhost:55432; skipped elsewhere.
 */
import type Stripe from 'stripe'
import type { Prisma } from '@/generated/prisma/client'

const mockRun = `cnl${Date.now().toString(36)}`
const mockCharge = { refunded: false, forbidden: false }
const mockNotifications = { fail: false }

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: jest.fn() }))
jest.mock('stripe', () =>
  jest.fn(() => ({
    paymentIntents: {
      retrieve: async (id: string, options?: { expand: string[] }) => {
        if (options && mockCharge.forbidden) {
          throw Object.assign(new Error('not permitted'), { type: 'StripePermissionError' })
        }
        return {
          id,
          status: 'succeeded',
          amount: 61000,
          currency: 'eur',
          metadata: {},
          latest_charge: { refunded: mockCharge.refunded },
        }
      },
    },
  })),
)
jest.mock('@/domains/notification/services/notificationService', () => {
  const actual = jest.requireActual('@/domains/notification/services/notificationService')
  return {
    ...actual,
    createNotification: (...args: unknown[]) => {
      if (mockNotifications.fail) return Promise.reject(new Error('notification failed'))
      return actual.createNotification(...args)
    },
  }
})
jest.mock('@/domains/notification/services/guestMessageService', () => ({
  markConfirmationOwed: jest.fn(),
  queueBookingConfirmation: jest.fn(),
  sendAccessIfDue: jest.fn(),
  sendBookingConfirmation: jest.fn(),
}))
jest.mock('@/domains/notification/services/emailService', () => ({
  EMAIL_BOOKING_SELECT: { id: true },
  sendNewBookingNotificationToOwner: jest.fn(),
  sendUnexpectedPaymentToOwner: jest.fn(),
}))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

type Step = 'create' | 'read' | 'update' | 'finalize'
type Doc = { id: number; status: 'draft' | 'settled'; totalCents: number; date: string }

const ix = {
  docs: new Map<string, Doc>(),
  steps: [] as Step[],
  /** `down`: never reached. `lost`: applied but never answered. */
  faults: {} as Partial<Record<Step, ('down' | 'lost')[]>>,
  hooks: {} as Partial<Record<Step, () => Promise<void>>>,
  next: 5000,
}

async function fakeFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const { pathname } = new URL(String(input))
  const id = Number(pathname.match(/invoice_receipts\/(\d+)/)?.[1]) || undefined
  const change = pathname.endsWith('/change-state.json') ? 'finalize' : 'update'
  const step: Step = init.method === 'POST' ? 'create' : init.method === 'PUT' ? change : 'read'
  ix.steps.push(step)
  const hook = ix.hooks[step]
  delete ix.hooks[step]
  await hook?.()
  const fault = ix.faults[step]?.shift()
  if (fault === 'down') throw new TypeError('network down')

  let doc: Doc
  if (step === 'create') {
    const body = JSON.parse(String(init.body)) as {
      proprietary_uid: string
      invoice_receipt: { date: string; items: { unit_price: number }[] }
    }
    const { items, date } = body.invoice_receipt
    const totalCents = items.reduce((sum, item) => sum + Math.round(item.unit_price * 100), 0)
    doc = ix.docs.get(body.proprietary_uid) ?? { id: ++ix.next, status: 'draft', totalCents, date }
    ix.docs.set(body.proprietary_uid, doc)
  } else {
    doc = [...ix.docs.values()].find((d) => d.id === id)!
    if (step === 'finalize') doc.status = 'settled'
    // Runs are hours apart, so a draft may be moved to a later day
    if (step === 'update') doc.date = (JSON.parse(String(init.body)) as { invoice_receipt: { date: string } }).invoice_receipt.date
  }
  if (fault === 'lost') throw new TypeError('socket hang up')

  const final = doc.status === 'settled'
  const taxes = doc.totalCents - Math.round(doc.totalCents / 1.06)
  return new Response(
    JSON.stringify({
      invoice_receipt: {
        id: doc.id,
        type: 'InvoiceReceipt',
        status: doc.status,
        date: doc.date,
        sequence_number: final ? `${doc.id}/T` : null,
        sequence_id: 7,
        atcud: final ? `ATCUD-${doc.id}` : 'N/D',
        client: { fiscal_id: '' },
        permalink: `https://example.test/doc/${doc.id}`,
        summary: { total: doc.totalCents / 100, before_taxes: (doc.totalCents - taxes) / 100, taxes: taxes / 100 },
      },
    }),
    { status: step === 'create' ? 201 : 200 },
  )
}

const describeDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip

describeDb('cancellations and refunds against invoices on a real database', () => {
  let db: typeof import('@/shared/lib/db').db
  let jobs: typeof import('../invoiceJobService')
  let worker: typeof import('../invoiceWorker')
  let cancellation: typeof import('../invoiceCancellationService')
  let payments: typeof import('@/domains/payment/services/paymentService')
  let reservations: typeof import('@/domains/booking/services/reservationService')
  let ownerId = ''
  let propertyId = ''
  let n = 0
  const realFetch = global.fetch

  beforeAll(async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_x'
    process.env.INVOICEXPRESS_API_KEY = 'ix-test-key'
    global.fetch = fakeFetch as typeof fetch
    ;({ db } = await import('@/shared/lib/db'))
    jobs = await import('../invoiceJobService')
    worker = await import('../invoiceWorker')
    cancellation = await import('../invoiceCancellationService')
    payments = await import('@/domains/payment/services/paymentService')
    reservations = await import('@/domains/booking/services/reservationService')
    ownerId = (await db.user.create({ data: { email: `${mockRun}@a.test`, role: 'OWNER' } })).id
    propertyId = (
      await db.property.create({
        data: { ownerId, title: 'Casa', slug: mockRun, description: 'x', address: 'x', city: 'Lisboa', pricePerNight: 100, status: 'ACTIVE' },
      })
    ).id
  })

  afterAll(async () => {
    global.fetch = realFetch
    if (!ownerId || !propertyId) return
    await db.invoiceAttempt.deleteMany({ where: { invoice: { booking: { propertyId } } } })
    await db.invoice.deleteMany({ where: { booking: { propertyId } } })
    await db.processedStripeEvent.deleteMany({ where: { id: { contains: mockRun } } })
    await db.booking.deleteMany({ where: { propertyId } })
    await db.notification.deleteMany({ where: { userId: ownerId } })
    await db.property.deleteMany({ where: { id: propertyId } })
    await db.user.deleteMany({ where: { id: ownerId } })
    await db.$disconnect()
  })

  beforeEach(() => {
    Object.assign(ix, { steps: [], faults: {}, hooks: {} })
    ix.docs.clear()
    Object.assign(mockCharge, { refunded: false, forbidden: false })
    mockNotifications.fail = false
    jest.restoreAllMocks()
    // The settings are one row shared with the suites running beside this one: answered here, not written
    const values = { ownerId, vatRate: 6, exemptionCode: null, seriesId: '7', seriesName: 'T' }
    jest.spyOn(db.invoicingSettings, 'findUnique').mockResolvedValue(values as never)
  })

  const booking = (data: Record<string, unknown> = {}) => {
    n += 1
    // Own dates, so that a reactivation finds them free
    const checkIn = new Date(Date.UTC(2031, 0, 1 + n * 5))
    return db.booking.create({
      data: {
        propertyId,
        confirmationCode: `${mockRun}-${n}`,
        guestName: 'Ana Sousa',
        guestEmail: `ana@${mockRun}.test`,
        guestCount: 1,
        checkIn,
        checkOut: new Date(checkIn.getTime() + 4 * 86_400_000),
        nights: 4,
        pricePerNight: 100,
        cleaningFee: 30,
        securityDeposit: 200,
        totalPrice: 630,
        discountAmount: 20,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentIntentId: `pi_${mockRun}_${n}`,
        ...data,
      },
    })
  }

  type State = 'none' | 'queued' | 'retrying' | 'draft' | 'unknown' | 'processing' | 'failed' | 'issued' | 'creditNote'
  // Out of reach of the workers of other suites: unreleased until a test runs ours, never due for delivery
  const STATES: Record<Exclude<State, 'none'>, Prisma.InvoiceUpdateInput> = {
    queued: {},
    retrying: { status: 'RETRYING', attempts: 2, lastErrorCode: 'temporary' },
    draft: { status: 'RETRYING', providerDocumentId: '11' },
    unknown: { status: 'RETRYING', providerDocumentId: '12', finalizeRequestedAt: new Date() },
    processing: { status: 'PROCESSING', lockedAt: new Date() },
    failed: { status: 'FAILED', lastErrorCode: 'rejected' },
    issued: { status: 'ISSUED', providerDocumentId: '13', documentNumber: '13/T', atcud: 'A', issuedAt: new Date(), nextAttemptAt: new Date('2099-01-01') },
    creditNote: { status: 'CREDIT_NOTE_REQUIRED', providerDocumentId: '14', documentNumber: '14/T' },
  }

  async function inState(state: State, data: Record<string, unknown> = {}) {
    const b = await booking(data)
    if (state === 'none') return b
    await db.$transaction((tx) => jobs.createInvoiceJob(tx, b.id))
    await db.invoice.update({ where: { bookingId: b.id }, data: STATES[state] })
    return b
  }

  /** A queued job our worker may take. */
  async function releasedJob() {
    const b = await inState('queued')
    await db.invoice.update({ where: { bookingId: b.id }, data: { releasedAt: new Date() } })
    return b
  }

  type Booking = Awaited<ReturnType<typeof booking>>

  const invoice = (bookingId: string) => db.invoice.findUnique({ where: { bookingId } })
  const stored = (bookingId: string) => db.invoice.findUniqueOrThrow({ where: { bookingId } })
  const current = (bookingId: string) => db.booking.findUniqueOrThrow({ where: { id: bookingId } })
  const notices = (bookingId: string) =>
    db.notification.findMany({
      where: { userId: ownerId, type: 'SYSTEM', data: { path: ['bookingId'], equals: bookingId } },
      orderBy: { createdAt: 'asc' },
    })
  const patch = (id: string, data: Record<string, unknown>) => reservations.updateReservation(id, data)
  const cancel = (id: string) => patch(id, { status: 'CANCELLED' })
  let runs = 0
  const run = (bookingId: string) => {
    // Each run is past any backoff set by the one before
    const now = new Date(Date.now() + ++runs * 7 * 3_600_000)
    return worker.processInvoiceJobs({ bookingIds: [bookingId], clock: () => now })
  }

  let events = 0
  const refundEvent = (b: Booking, refunded: number, id = `evt_${mockRun}_${++events}`) =>
    ({
      id,
      type: 'charge.refunded',
      data: {
        object: {
          id: `ch_${b.id}`,
          payment_intent: b.paymentIntentId,
          amount: 61000,
          amount_refunded: refunded,
          refunded: refunded >= 61000,
        },
      },
    }) as unknown as Stripe.Event
  const refund = (b: Booking, cents = 61000) => payments.processStripeEvent(refundEvent(b, cents))
  const succeeded = (b: Booking) =>
    payments.processStripeEvent({
      id: `evt_${mockRun}_${++events}`,
      type: 'payment_intent.succeeded',
      data: { object: { id: b.paymentIntentId, amount: 61000, currency: 'eur', metadata: { bookingId: b.id } } },
    } as unknown as Stripe.Event)

  // ─── Every path, every invoice state ───────────────────────────────────────

  const PATHS: [string, (b: Booking) => Promise<unknown>, Record<string, unknown>?][] = [
    ['the host cancels', (b) => cancel(b.id)],
    [
      'the host cancels and Stripe shows the money given back',
      (b) =>
        reservations.updateReservation(b.id, { status: 'CANCELLED' }, { paymentIntentId: b.paymentIntentId, refunded: true }),
    ],
    ['cancelReservation', (b) => reservations.cancelReservation(b.id)],
    [
      'a pending booking is cancelled',
      (b) => db.$transaction((tx) => reservations.cancelPendingReservation(tx, b.id)),
      { status: 'PENDING' },
    ],
    ['the host marks it refunded', (b) => patch(b.id, { paymentStatus: 'REFUNDED' })],
    ['Stripe reports a full refund', (b) => refund(b)],
  ]

  describe.each(PATHS)('when %s', (_name, act, data) => {
    it('leaves a booking without an invoice alone', async () => {
      const b = await inState('none', data)
      await act(b)
      expect(await invoice(b.id)).toBeNull()
      expect(await notices(b.id)).toEqual([])
    })

    it.each(['queued', 'retrying'] as const)('stops a %s job that never reached the provider', async (state) => {
      const b = await inState(state, data)
      const before = await stored(b.id)
      await act(b)
      expect(await stored(b.id)).toEqual({
        ...before,
        status: 'FAILED',
        lastErrorCode: 'BOOKING_CANCELLED',
        lastErrorMessage: 'The booking was cancelled, refunded or is no longer paid',
        updatedAt: expect.any(Date),
      })
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(ix.steps).toEqual([])
      expect(await notices(b.id)).toEqual([])
    })

    it.each(['draft', 'unknown', 'processing', 'failed', 'creditNote'] as const)(
      'does not touch a %s invoice',
      async (state) => {
        const b = await inState(state, data)
        const before = await stored(b.id)
        await act(b)
        expect(await stored(b.id)).toEqual(before)
        expect(await notices(b.id)).toEqual([])
      },
    )

    it('asks for a credit note on an issued invoice, telling the host once', async () => {
      const b = await inState('issued', data)
      const before = await stored(b.id)
      await act(b)
      await act(b).catch(() => {})
      expect(await stored(b.id)).toEqual({ ...before, status: 'CREDIT_NOTE_REQUIRED', updatedAt: expect.any(Date) })
      expect(await notices(b.id)).toEqual([
        expect.objectContaining({
          title: 'Nota de crédito necessária',
          message: `A reserva ${b.confirmationCode} foi cancelada ou reembolsada e a fatura 13/T de Ana Sousa já foi emitida. Emita a nota de crédito no InvoiceXpress.`,
          data: { bookingId: b.id, invoiceId: before.id },
        }),
      ])
      expect(ix.steps).toEqual([])
    })
  })

  describe('the host marks the booking unpaid', () => {
    it('stops a queued job but keeps an issued invoice ISSUED', async () => {
      const queued = await inState('queued')
      const issued = await inState('issued')
      await patch(queued.id, { paymentStatus: 'UNPAID' })
      await patch(issued.id, { paymentStatus: 'UNPAID' })
      expect(await stored(queued.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'BOOKING_CANCELLED' })
      expect(await stored(issued.id)).toMatchObject({ status: 'ISSUED' })
      expect(await notices(issued.id)).toEqual([])
    })
  })

  it('other edits of the booking change nothing', async () => {
    const b = await inState('queued')
    const before = await stored(b.id)
    await patch(b.id, { ownerNotes: 'note' })
    await patch(b.id, { checkedInAt: new Date() })
    await patch(b.id, { status: 'COMPLETED', checkedOutAt: new Date() })
    expect(await stored(b.id)).toEqual(before)
  })

  // ─── Rollback ──────────────────────────────────────────────────────────────

  it('a failure here undoes the cancellation', async () => {
    const b = await inState('issued')
    mockNotifications.fail = true
    await expect(cancel(b.id)).rejects.toThrow('notification failed')
    expect(await current(b.id)).toMatchObject({ status: 'CONFIRMED' })
    expect(await stored(b.id)).toMatchObject({ status: 'ISSUED' })
  })

  it('a failure here undoes the refund, and the redelivered event applies it', async () => {
    const b = await inState('issued')
    const event = refundEvent(b, 61000)
    mockNotifications.fail = true
    await expect(payments.processStripeEvent(event)).rejects.toThrow('notification failed')
    expect(await current(b.id)).toMatchObject({ paymentStatus: 'PAID' })
    expect(await db.processedStripeEvent.findUnique({ where: { id: event.id } })).toBeNull()

    mockNotifications.fail = false
    await payments.processStripeEvent(event)
    expect(await current(b.id)).toMatchObject({ paymentStatus: 'REFUNDED' })
    expect(await stored(b.id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED' })
  })

  // ─── Jobs in progress: the worker decides ──────────────────────────────────

  it('a draft left at the provider is never finalized after a cancellation', async () => {
    const b = await releasedJob()
    ix.faults.finalize = ['down']
    await run(b.id)
    // The read of the next run proves the finalize did not happen
    await cancel(b.id)
    ix.steps = []
    expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
    expect(ix.steps).toEqual(['read'])
    expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'BOOKING_NOT_PAID' })
  })

  it('a finalize that was applied but never answered needs a credit note', async () => {
    const b = await releasedJob()
    ix.faults.finalize = ['lost']
    await run(b.id)
    expect((await stored(b.id)).finalizeRequestedAt).not.toBeNull()
    await refund(b)
    expect(await notices(b.id)).toEqual([])
    await run(b.id)
    expect(await stored(b.id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED' })
    expect(await notices(b.id)).toHaveLength(1)
  })

  // ─── Races ─────────────────────────────────────────────────────────────────

  const gate = () => {
    let open = () => {}
    const closed = new Promise<void>((resolve) => (open = resolve))
    return { closed, open }
  }
  const backend = async (tx: Prisma.TransactionClient) =>
    (await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0].pid
  /** Waits until a statement is blocked by `pid`, and returns who is. */
  async function blockedBy(pid: number) {
    for (let i = 0; i < 200; i++) {
      const [row] = await db.$queryRaw<{ pid: number }[]>`
        SELECT pid FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid)) LIMIT 1`
      if (row) return row.pid
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error(`nothing waits for ${pid}`)
  }

  it('the cancellation holds the booking while the worker finalizes: the worker sees it', async () => {
    const b = await releasedJob()
    const commit = gate()
    let cancelling: Promise<unknown> = Promise.resolve()
    let canceller = 0
    ix.hooks.finalize = async () => {
      const written = gate()
      cancelling = db.$transaction(async (tx) => {
        canceller = await backend(tx)
        await tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } })
        await cancellation.syncInvoiceWithBooking(tx, b.id)
        written.open()
        await commit.closed
      })
      await written.closed
    }
    const running = run(b.id)
    await new Promise((resolve) => setTimeout(resolve, 50))
    await blockedBy(canceller)
    commit.open()
    await Promise.all([running, cancelling])
    expect(await stored(b.id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED' })
    expect(await notices(b.id)).toHaveLength(1)
  })

  it('the worker saves the invoice while the cancellation waits: the cancellation sees it', async () => {
    const b = await releasedJob()
    const release = gate()
    let holding: Promise<unknown> = Promise.resolve()
    let holder = 0
    // Holding the invoice row stops `issue` after it has locked the booking
    ix.hooks.finalize = async () => {
      const held = gate()
      holding = db.$transaction(async (tx) => {
        holder = await backend(tx)
        await tx.$queryRaw`SELECT id FROM invoices WHERE "bookingId" = ${b.id} FOR NO KEY UPDATE`
        held.open()
        await release.closed
      })
      await held.closed
    }
    const running = run(b.id)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const issuing = await blockedBy(holder)
    const cancelling = cancel(b.id)
    await blockedBy(issuing)
    release.open()
    await Promise.all([holding, running, cancelling])
    expect(await stored(b.id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED' })
    expect(await notices(b.id)).toHaveLength(1)
  })

  it('never leaves an ISSUED invoice on a booking cancelled while the worker ran', async () => {
    for (let round = 0; round < 25; round++) {
      ix.docs.clear()
      const b = await releasedJob()
      await Promise.all([
        run(b.id),
        new Promise((resolve) => setTimeout(resolve, Math.random() * 30)).then(() => cancel(b.id)),
      ])
      const { status } = await stored(b.id)
      const finalized = [...ix.docs.values()].some((doc) => doc.status === 'settled')
      expect(status).toBe(finalized ? 'CREDIT_NOTE_REQUIRED' : 'FAILED')
      if (finalized) expect(await notices(b.id)).toHaveLength(1)
    }
  }, 30_000)

  // ─── Reactivation ──────────────────────────────────────────────────────────

  describe('a cancelled booking that is reactivated', () => {
    it('gets its stopped job back and it is issued', async () => {
      const b = await releasedJob()
      await cancel(b.id)
      await patch(b.id, { status: 'CONFIRMED' })
      expect(await stored(b.id)).toMatchObject({ status: 'PENDING', attempts: 0, lastErrorCode: null, lastErrorMessage: null })
      expect(await run(b.id)).toEqual({ issued: 1, retrying: 0, failed: 0 })
    })

    it('issues the draft the worker gave up on, without a second create', async () => {
      const b = await releasedJob()
      ix.faults.finalize = ['down']
      await run(b.id)
      await cancel(b.id)
      await run(b.id)
      await patch(b.id, { status: 'CONFIRMED' })
      expect(await run(b.id)).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(ix.steps.filter((step) => step === 'create')).toHaveLength(1)
    })

    it('keeps a job the host had not released waiting for the host', async () => {
      const b = await inState('queued')
      await cancel(b.id)
      await patch(b.id, { status: 'CONFIRMED' })
      expect(await stored(b.id)).toMatchObject({ status: 'PENDING', releasedAt: null })
    })

    it('a booking marked paid again gets its job back', async () => {
      const b = await releasedJob()
      await patch(b.id, { paymentStatus: 'UNPAID' })
      await patch(b.id, { paymentStatus: 'PAID' })
      expect(await stored(b.id)).toMatchObject({ status: 'PENDING' })
    })

    it('stays stopped while the payment is refunded', async () => {
      const b = await releasedJob()
      await refund(b)
      await cancel(b.id)
      await patch(b.id, { status: 'CONFIRMED' })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'BOOKING_CANCELLED' })
    })

    it.each(['creditNote', 'failed', 'issued'] as const)('never undoes a %s invoice', async (state) => {
      const b = await inState(state)
      await cancel(b.id)
      const before = await stored(b.id)
      const told = await notices(b.id)
      await patch(b.id, { status: 'CONFIRMED' })
      await cancel(b.id)
      expect(await stored(b.id)).toEqual(before)
      expect(await notices(b.id)).toEqual(told)
    })
  })

  // ─── Refunds from the Stripe dashboard ─────────────────────────────────────

  describe('charge.refunded', () => {
    it('records a full refund once, without cancelling the booking', async () => {
      const b = await inState('issued')
      const event = refundEvent(b, 61000)
      await payments.processStripeEvent(event)
      await payments.processStripeEvent(event)
      await refund(b)
      expect(await current(b.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'REFUNDED', checkIn: b.checkIn })
      expect(await stored(b.id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED' })
      expect(await notices(b.id)).toHaveLength(1)
    })

    it('tells the host once per partial refund, keeping the fiscal status', async () => {
      const b = await inState('issued')
      const before = await stored(b.id)
      const event = refundEvent(b, 21050)
      await payments.processStripeEvent(event)
      await payments.processStripeEvent(event)
      expect(await current(b.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' })
      expect(await stored(b.id)).toEqual(before)
      expect(await notices(b.id)).toEqual([
        expect.objectContaining({
          title: 'Reembolso parcial: verificar fatura',
          message: `Foram reembolsados €210.50 da reserva ${b.confirmationCode}. Verifique se a fatura 13/T de Ana Sousa precisa de uma nota de crédito parcial no InvoiceXpress (a caução não é faturada).`,
          data: { bookingId: b.id, invoiceId: before.id },
        }),
      ])
    })

    it('treats partial refunds that add up to the total as a full one', async () => {
      const b = await inState('issued')
      await refund(b, 25000)
      await refund(b, 61000)
      expect(await current(b.id)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'REFUNDED' })
      expect(await stored(b.id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED' })
      expect((await notices(b.id)).map((notice) => notice.title)).toEqual([
        'Reembolso parcial: verificar fatura',
        'Nota de crédito necessária',
      ])
    })

    it('says nothing about a partial refund that arrives after the full one', async () => {
      const b = await inState('issued')
      await refund(b, 61000)
      await refund(b, 20000)
      expect(await current(b.id)).toMatchObject({ paymentStatus: 'REFUNDED' })
      expect(await notices(b.id)).toHaveLength(1)
    })

    it.each(['none', 'queued', 'draft', 'creditNote'] as const)(
      'a partial refund with a %s invoice changes nothing',
      async (state) => {
        const b = await inState(state)
        const before = await invoice(b.id)
        await refund(b, 1000)
        expect(await invoice(b.id)).toEqual(before)
        expect(await current(b.id)).toMatchObject({ paymentStatus: 'PAID' })
        expect(await notices(b.id)).toEqual([])
      },
    )

    it.each([[20000, 0], [20001, 1]])(
      'a partial refund of %i cents against a deposit of 200 € gives %i notices',
      async (cents, count) => {
        const b = await inState('issued')
        await refund(b, cents)
        expect(await notices(b.id)).toHaveLength(count)
      },
    )

    it.each(['queued', 'retrying', 'draft', 'unknown', 'processing', 'failed'] as const)(
      'tells the host once of a partial refund while the invoice is %s',
      async (state) => {
        const b = await inState(state)
        const before = await invoice(b.id)
        const event = refundEvent(b, 25000)
        await payments.processStripeEvent(event)
        await payments.processStripeEvent(event)
        expect(await invoice(b.id)).toEqual(before)
        expect(await notices(b.id)).toEqual([
          expect.objectContaining({
            title: 'Reembolso parcial antes da fatura',
            message: `Foram reembolsados €250.00 da reserva ${b.confirmationCode}. A fatura de Ana Sousa ainda não foi emitida e seria emitida pelo valor total. Verifique antes de a emitir.`,
          }),
        ])
      },
    )

    it('says nothing of an invoice that a cancelled booking will never get', async () => {
      const b = await inState('failed')
      await db.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } })
      await refund(b, 25000)
      expect(await notices(b.id)).toEqual([])
    })

    it('a partial refund that meets the invoice being saved sees it issued', async () => {
      const b = await releasedJob()
      let release!: () => void
      const released = new Promise<void>((resolve) => (release = resolve))
      let holding: Promise<unknown> = Promise.resolve()
      let holder = 0
      // Holding the invoice row stops `issue` after it has locked the booking
      ix.hooks.finalize = () =>
        new Promise<void>((held) => {
          holding = db.$transaction(async (tx) => {
            holder = await backend(tx)
            await tx.$queryRaw`SELECT id FROM invoices WHERE "bookingId" = ${b.id} FOR NO KEY UPDATE`
            held()
            await released
          })
        })
      const running = run(b.id)
      await new Promise((resolve) => setTimeout(resolve, 50))
      const issuing = await blockedBy(holder)
      const refunding = refund(b, 25000)
      await blockedBy(issuing)
      release()
      await Promise.all([holding, running, refunding])
      expect((await notices(b.id)).map((n) => n.title)).toEqual(['Reembolso parcial: verificar fatura'])
    })

    describe('a hold the host marked refunded by hand', () => {
      const alerts = (bookingId: string) =>
        db.notification.findMany({
          where: { userId: ownerId, type: 'PAYMENT_RECEIVED', data: { path: ['bookingId'], equals: bookingId } },
        })
      const marked = async () => {
        const b = await booking({ status: 'PENDING', paymentStatus: 'UNPAID', expiresAt: new Date('2099-01-01') })
        await patch(b.id, { paymentStatus: 'REFUNDED' })
        return b
      }
      async function sweepOwn() {
        const findMany = db.booking.findMany.bind(db.booking)
        jest.spyOn(db.booking, 'findMany').mockImplementationOnce(((args: Prisma.BookingFindManyArgs) =>
          findMany({ ...args, where: { ...args.where, propertyId } })) as never)
        return payments.releaseAbandonedHolds(new Date('2100-01-01'))
      }

      it.each([false, true])('flags money Stripe does not show as refunded (charge unreadable: %s)', async (forbidden) => {
        const b = await marked()
        Object.assign(mockCharge, { forbidden })
        await succeeded(b)
        expect(await current(b.id)).toMatchObject({ status: 'PENDING', paymentStatus: 'REFUNDED' })
        expect((await alerts(b.id)).map((n) => n.title)).toEqual(['Pagamento inesperado: verificar'])
        expect(await invoice(b.id)).toBeNull()
        // Not left for the sweeps of the tests that follow
        await db.booking.delete({ where: { id: b.id } })
      })

      it('is kept by the sweep, which flags the money', async () => {
        const b = await marked()
        expect(await sweepOwn()).toMatchObject({ released: 0, kept: 1 })
        expect(await current(b.id)).toMatchObject({ status: 'PENDING' })
        expect(await alerts(b.id)).toHaveLength(1)
        await db.booking.delete({ where: { id: b.id } })
      })
    })

    it('ignores a payment it does not know', async () => {
      const b = await inState('issued')
      await refund({ ...b, paymentIntentId: `pi_${mockRun}_unknown` })
      await refund({ ...b, paymentIntentId: null })
      expect(await current(b.id)).toMatchObject({ paymentStatus: 'PAID' })
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED' })
    })

    it.each([
      ['the charge is readable', false],
      ['the key may not read the charge', true],
    ])('before the payment event, confirms nothing when %s', async (_label, forbidden) => {
      const b = await booking({ status: 'PENDING', paymentStatus: 'UNPAID', expiresAt: new Date('2099-01-01') })
      await refund(b)
      expect(await current(b.id)).toMatchObject({ status: 'PENDING', paymentStatus: 'REFUNDED' })

      Object.assign(mockCharge, { refunded: true, forbidden })
      await succeeded(b)
      expect(await current(b.id)).toMatchObject({ status: 'PENDING', paymentStatus: 'REFUNDED' })
      expect(await invoice(b.id)).toBeNull()

      // The sweep still frees the hold that was never confirmed
      const findMany = db.booking.findMany.bind(db.booking)
      jest.spyOn(db.booking, 'findMany').mockImplementationOnce(((args: Prisma.BookingFindManyArgs) =>
        findMany({ ...args, where: { ...args.where, propertyId } })) as never)
      expect(await payments.releaseAbandonedHolds(new Date('2100-01-01'))).toMatchObject({ released: 1, failed: 0 })
      expect(await current(b.id)).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' })
    })
  })
})
