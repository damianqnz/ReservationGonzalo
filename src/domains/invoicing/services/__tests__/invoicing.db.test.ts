/**
 * @jest-environment node
 *
 * Invoice jobs and their worker against a real Postgres, with InvoiceXpress faked at `fetch` and
 * Stripe at its client. Runs only against the throwaway database on localhost:55432; skipped elsewhere.
 */
import type Stripe from 'stripe'
import type { Prisma } from '@/generated/prisma/client'
import { todayIn } from '@/domains/calendar/lib/calendarDays'

const mockRun = `inv${Date.now().toString(36)}`
const mockAfter: (() => unknown)[] = []

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (work: () => unknown) => mockAfter.push(work),
}))
jest.mock('stripe', () => jest.fn(() => ({ paymentIntents: { retrieve: async (id: string) => ({ id, latest_charge: null }) } })))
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
/** `lost`: applied but never answered. `down`: never reached. A number: that HTTP status, nothing applied. */
type Fault = 'lost' | 'down' | number
type Doc = { id: number; status: 'draft' | 'settled' | 'canceled' | 'deleted'; totalCents: number; taxesCents: number; date: string; fiscalId: string; type?: string; sequenceId?: number; exemption?: string }
type Request = { step: Step; id?: number; body?: CreateBody }
type CreateBody = {
  proprietary_uid: string
  invoice_receipt: {
    date: string
    tax_exemption?: string
    sequence_id?: number
    prices_include_tax: boolean
    client: Record<string, string | undefined>
    items: { name: string; unit_price: number; quantity: string; tax: { value: number } }[]
  }
}

const ix = {
  docs: new Map<number, Doc>(),
  byUid: new Map<string, number>(),
  requests: [] as Request[],
  faults: {} as Partial<Record<Step, Fault[]>>,
  hooks: {} as Partial<Record<Step, () => Promise<void>>>,
  extraCents: 0,
  /** Steps whose answers carry no document number. */
  numberless: [] as Step[],
  finalizeStaysDraft: false,
  errorText: '',
  newType: 'InvoiceReceipt' as string | undefined,
  afterUpdate: undefined as ((doc: Doc) => unknown) | undefined,
  next: 1000,
  reset() {
    this.docs.clear()
    this.byUid.clear()
    this.requests = []
    this.faults = {}
    this.hooks = {}
    this.extraCents = 0
    this.numberless = []
    this.finalizeStaysDraft = false
    this.errorText = ''
    this.newType = 'InvoiceReceipt'
    this.afterUpdate = undefined
  },
  count(step: Step) {
    return this.requests.filter((r) => r.step === step).length
  },
}

function answer(doc: Doc, step: Step, status = 200) {
  const final = doc.status === 'settled'
  return new Response(
    JSON.stringify({
      invoice_receipt: {
        id: doc.id,
        type: doc.type,
        status: doc.status,
        date: doc.date,
        sequence_number: final && !ix.numberless.includes(step) ? `${doc.id}/T` : null,
        sequence_id: doc.sequenceId ?? 7,
        atcud: final ? `ATCUD-${doc.id}` : 'N/D',
        client: { fiscal_id: doc.fiscalId },
        permalink: `https://example.test/doc/${doc.id}`,
        summary: {
          total: doc.totalCents / 100,
          before_taxes: (doc.totalCents - doc.taxesCents) / 100,
          taxes: doc.taxesCents / 100,
        },
      },
    }),
    { status },
  )
}

/** The series of the account, as asked for after issuing in a series the settings do not name */
const account = { asked: 0, down: false, series: [] as number[] }

async function fakeFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const { pathname } = new URL(String(input))
  if (pathname.endsWith('/sequences')) {
    account.asked++
    if (account.down) return new Response('{}', { status: 500 })
    const sequences = account.series.map((id) => ({ id, serie_name: `S${id}` }))
    return new Response(JSON.stringify({ sequences, totals: { pages: 1 } }))
  }
  const id = Number(pathname.match(/invoice_receipts\/(\d+)/)?.[1]) || undefined
  const change = pathname.endsWith('/change-state.json') ? 'finalize' : 'update'
  const step: Step = init.method === 'POST' ? 'create' : init.method === 'PUT' ? change : 'read'
  const body = step === 'create' || step === 'update' ? (JSON.parse(String(init.body)) as CreateBody) : undefined
  ix.requests.push({ step, id, body })
  const hook = ix.hooks[step]
  delete ix.hooks[step]
  await hook?.()
  const fault = ix.faults[step]?.shift()
  if (fault === 'down') throw new TypeError('network down')
  if (typeof fault === 'number') {
    return new Response(JSON.stringify({ errors: [{ error: ix.errorText || `refused ${fault}` }] }), { status: fault })
  }

  let doc: Doc
  if (step === 'create' && body) {
    const existing = ix.byUid.get(body.proprietary_uid)
    if (existing) doc = ix.docs.get(existing)!
    else {
      const { items, date } = body.invoice_receipt
      const totalCents = items.reduce((sum, i) => sum + Math.round(i.unit_price * 100), 0) + ix.extraCents
      const rate = items[0].tax.value
      const taxesCents = totalCents - Math.round(totalCents / (1 + rate / 100))
      const fiscalId = body.invoice_receipt.client.fiscal_id ?? ''
      const { sequence_id: sequenceId, tax_exemption: exemption } = body.invoice_receipt
      doc = { id: ++ix.next, status: 'draft', totalCents, date, taxesCents, fiscalId, type: ix.newType, sequenceId, exemption }
      ix.docs.set(doc.id, doc)
      ix.byUid.set(body.proprietary_uid, doc.id)
    }
  } else {
    doc = ix.docs.get(id!)!
    if (step === 'finalize' && !ix.finalizeStaysDraft) doc.status = 'settled'
    if (body) {
      const next = body.invoice_receipt
      doc.date = next.date
      doc.taxesCents = doc.totalCents - Math.round(doc.totalCents / (1 + next.items[0].tax.value / 100))
      doc.sequenceId = next.sequence_id ?? doc.sequenceId
      // As documented: M00 clears, omitting keeps
      if (next.tax_exemption) doc.exemption = next.tax_exemption === 'M00' ? undefined : next.tax_exemption
    }
    if (step === 'update') ix.afterUpdate?.(doc)
  }
  if (fault === 'lost') throw new TypeError('socket hang up')
  return answer(doc, step, step === 'create' ? 201 : 200)
}

const describeDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip

describeDb('invoicing on a real database', () => {
  let db: typeof import('@/shared/lib/db').db
  let jobs: typeof import('../invoiceJobService')
  let worker: typeof import('../invoiceWorker')
  let payments: typeof import('@/domains/payment/services/paymentService')
  let ownerId = ''
  let otherOwnerId = ''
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
    payments = await import('@/domains/payment/services/paymentService')
    ownerId = (await db.user.create({ data: { email: `${mockRun}@a.test`, role: 'OWNER' } })).id
    otherOwnerId = (await db.user.create({ data: { email: `${mockRun}@b.test`, role: 'OWNER' } })).id
    propertyId = (
      await db.property.create({
        data: { ownerId, title: 'Casa', slug: mockRun, description: 'x', address: 'x', city: 'Lisboa', pricePerNight: 100 },
      })
    ).id
  })

  afterAll(async () => {
    global.fetch = realFetch
    if (!ownerId || !propertyId) return
    await db.invoiceAttempt.deleteMany({ where: { invoice: { booking: { propertyId } } } })
    await db.invoice.deleteMany({ where: { booking: { propertyId } } })
    const own = await db.booking.findMany({ where: { propertyId }, select: { id: true } })
    await db.processedStripeEvent.deleteMany({ where: { id: { in: own.map((b) => `confirmation-due:${b.id}`) } } })
    await db.processedStripeEvent.deleteMany({ where: { id: { contains: mockRun } } })
    await db.booking.deleteMany({ where: { propertyId } })
    await db.invoicingSettings.deleteMany({ where: { ownerId: { in: [ownerId, otherOwnerId] } } })
    await db.notification.deleteMany({ where: { userId: { in: [ownerId, otherOwnerId] } } })
    await db.property.deleteMany({ where: { id: propertyId } })
    await db.user.deleteMany({ where: { id: { in: [ownerId, otherOwnerId] } } })
    await db.$disconnect()
  })

  const settings = (data: Record<string, unknown> = {}) => {
    const values = { ownerId, autoIssue: true, vatRate: 6, exemptionCode: null, seriesId: '7', seriesName: 'T', ...data }
    return db.invoicingSettings.upsert({ where: { id: 1 }, create: values, update: values })
  }

  beforeEach(async () => {
    ix.reset()
    mockAfter.length = 0
    await settings()
  })

  const booking = (data: Record<string, unknown> = {}) => {
    n += 1
    return db.booking.create({
      data: {
        propertyId,
        confirmationCode: `${mockRun}-${n}`,
        guestName: 'Ana Sousa',
        guestEmail: `ana@${mockRun}.test`,
        guestCountry: 'PT',
        guestCount: 2,
        checkIn: new Date('2030-03-01T00:00:00Z'),
        checkOut: new Date('2030-03-05T00:00:00Z'),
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
  const createJob = (bookingId: string) => db.$transaction((tx) => jobs.createInvoiceJob(tx, bookingId))
  async function job(data: Record<string, unknown> = {}) {
    const b = await booking(data)
    await createJob(b.id)
    return b
  }
  // Ahead of the column default of `nextAttemptAt`, which is the real clock
  const T0 = new Date(Math.ceil(Date.now() / 86_400_000) * 86_400_000 + 12 * 60 * 60 * 1000)
  const later = (ms: number) => new Date(T0.getTime() + ms)
  const HOUR = 60 * 60 * 1000
  const DAY = 24 * HOUR
  const lisbonDay = (date: Date) => todayIn('Europe/Lisbon', date)
  const steps = () => ix.requests.map((r) => r.step)
  const documentOf = (bookingId: string) => ix.docs.get(ix.byUid.get(`invoice:${bookingId}`)!)!
  const run = (bookingId: string, now = T0, extra: Record<string, unknown> = {}) =>
    worker.processInvoiceJobs({ bookingIds: [bookingId], clock: () => now, ...extra })
  const invoice = (bookingId: string) =>
    db.invoice.findUnique({ where: { bookingId }, include: { attemptLog: { orderBy: { createdAt: 'asc' } } } })
  const stored = async (bookingId: string) => (await invoice(bookingId))!
  const notices = (bookingId: string) =>
    db.notification.count({ where: { userId: ownerId, type: 'SYSTEM', data: { path: ['bookingId'], equals: bookingId } } })
  const webhook = (b: { id: string; paymentIntentId: string | null; }, eventId = 'evt') =>
    payments.processStripeEvent({
      id: `${eventId}_${b.paymentIntentId}`,
      type: 'payment_intent.succeeded',
      data: { object: { id: b.paymentIntentId, amount: 61000, currency: 'eur', metadata: { bookingId: b.id } } },
    } as unknown as Stripe.Event)
  const unpaid = { status: 'PENDING', paymentStatus: 'UNPAID' }

  describe('job creation', () => {
    it('the same payment delivered twice gives one job, snapshotting a final consumer', async () => {
      const b = await booking(unpaid)
      await webhook(b)
      await webhook(b)
      await Promise.allSettled([webhook(b, 'evt2'), webhook(b, 'evt3')])

      expect(await db.invoice.count({ where: { bookingId: b.id } })).toBe(1)
      expect(await stored(b.id)).toMatchObject({
        idempotencyKey: `invoice:${b.id}`,
        status: 'PENDING',
        customerName: 'Ana Sousa',
        customerEmail: `ana@${mockRun}.test`,
        customerCountry: 'PT',
        customerTaxNumber: null,
        accommodationCents: 38000,
        cleaningFeeCents: 3000,
        totalCents: 41000,
      })
    })

    it('snapshots the fiscal data the guest gave', async () => {
      const b = await job({
        fiscalName: 'Sousa Lda',
        fiscalTaxNumber: '501964843',
        fiscalAddress: 'Rua A 1',
        fiscalPostalCode: '1000-001',
        fiscalCity: 'Lisboa',
        fiscalCountry: 'ES',
      })
      expect(await stored(b.id)).toMatchObject({
        customerName: 'Sousa Lda',
        customerTaxNumber: '501964843',
        customerAddress: 'Rua A 1',
        customerPostalCode: '1000-001',
        customerCity: 'Lisboa',
        customerCountry: 'ES',
      })
    })

    it('a second creation in the same transaction is a silent no-op that keeps it usable', async () => {
      const b = await booking()
      await db.$transaction(async (tx) => {
        await jobs.createInvoiceJob(tx, b.id)
        await jobs.createInvoiceJob(tx, b.id)
        await tx.booking.update({ where: { id: b.id }, data: { ownerNotes: 'after' } })
      })
      expect(await db.invoice.count({ where: { bookingId: b.id } })).toBe(1)
      expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).ownerNotes).toBe('after')
    })

    it('a rollback leaves no job', async () => {
      const b = await booking()
      await expect(
        db.$transaction(async (tx) => {
          await jobs.createInvoiceJob(tx, b.id)
          expect(await tx.invoice.count({ where: { bookingId: b.id } })).toBe(1)
          throw new Error('confirmation failed')
        }),
      ).rejects.toThrow('confirmation failed')
      expect(await invoice(b.id)).toBeNull()
    })

    it('nothing invoiceable creates no job', async () => {
      const b = await job({ totalPrice: 200, pricePerNight: 0, cleaningFee: 0, discountAmount: 0 })
      expect(await invoice(b.id)).toBeNull()
    })

    it.each([
      ['autoIssue off', () => settings({ autoIssue: false })],
      ['settings of another owner', () => settings({ ownerId: otherOwnerId })],
      ['no settings', () => db.invoicingSettings.deleteMany({ where: { id: 1 } })],
    ])('%s: the job waits and the worker leaves it alone', async (_label, arrange) => {
      await arrange()
      const b = await job()
      expect((await stored(b.id)).releasedAt).toBeNull()
      // Turning it on later affects only later jobs
      await settings()
      expect(await run(b.id, later(DAY))).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(await stored(b.id)).toMatchObject({ status: 'PENDING', attempts: 0 })
      expect(ix.requests).toEqual([])
    })
  })

  describe('worker', () => {
    it('creates, checks and finalizes one document and records it', async () => {
      const b = await job()
      expect((await stored(b.id)).releasedAt).not.toBeNull()

      expect(await run(b.id)).toEqual({ issued: 1, retrying: 0, failed: 0 })

      const sent = ix.requests[0].body!
      expect(sent.proprietary_uid).toBe(`invoice:${b.id}`)
      expect(sent.invoice_receipt).toMatchObject({
        prices_include_tax: true,
        sequence_id: 7,
        client: { name: 'Ana Sousa', code: b.id, country: 'Portugal' },
        items: [
          { unit_price: 380, quantity: '1', tax: { value: 6 } },
          { unit_price: 30, quantity: '1', tax: { value: 6 } },
        ],
      })
      expect(sent.invoice_receipt.client.fiscal_id).toBeUndefined()
      expect(ix.requests.map((r) => r.step)).toEqual(['create', 'finalize'])

      const saved = await stored(b.id)
      const id = ix.byUid.get(`invoice:${b.id}`)!
      expect(saved).toMatchObject({
        status: 'ISSUED',
        providerDocumentId: String(id),
        providerDocumentType: 'InvoiceReceipt',
        documentNumber: `${id}/T`,
        atcud: `ATCUD-${id}`,
        permalink: `https://example.test/doc/${id}`,
        seriesId: '7',
        seriesName: 'T',
        issuedAt: T0,
        lockedAt: null,
        lastErrorCode: null,
        pdfStatus: 'PENDING',
        emailStatus: 'PENDING',
      })
      expect(Number(saved.vatRate)).toBe(6)
      expect(saved.attemptLog.map((a) => [a.step, a.outcome])).toEqual([
        ['PRECHECK', 'SUCCESS'],
        ['CREATE_DRAFT', 'SUCCESS'],
        ['FINALIZE', 'SUCCESS'],
      ])
      expect(await run(b.id, later(DAY))).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(ix.requests).toHaveLength(2)
    })

    it('dates the document in Lisbon and sends the exemption when the rate is 0', async () => {
      await settings({ vatRate: 0, exemptionCode: 'M10', seriesId: null, seriesName: null })
      const b = await job()
      // 00:30 on the 1st in Lisbon
      await run(b.id, new Date('2031-06-30T23:30:00Z'))
      expect(ix.requests[0].body!.invoice_receipt).toMatchObject({ date: '2031-07-01', tax_exemption: 'M10' })
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED', exemptionCode: 'M10' })
    })

    it('two concurrent workers create one document', async () => {
      for (let round = 0; round < 15; round++) {
        ix.reset()
        const b = await job()
        const results = await Promise.all([run(b.id), run(b.id)])
        expect(results.reduce((sum, r) => sum + r.issued, 0)).toBe(1)
        expect([ix.count('create'), ix.count('finalize'), ix.docs.size]).toEqual([1, 1, 1])
      }
    })

    it('a create that times out is retried with the same proprietary_uid, after the backoff', async () => {
      ix.faults.create = ['lost']
      const b = await job()
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 1, failed: 0 })
      const waiting = await stored(b.id)
      expect(waiting).toMatchObject({ status: 'RETRYING', attempts: 1, lockedAt: null, lastErrorCode: 'unknown_outcome' })
      expect(waiting.nextAttemptAt.getTime()).toBeGreaterThan(T0.getTime())

      expect(await run(b.id, later(1000))).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(await run(b.id, later(DAY))).toEqual({ issued: 1, retrying: 0, failed: 0 })
      const uids = ix.requests.flatMap((r) => r.body?.proprietary_uid ?? [])
      expect(uids).toEqual([`invoice:${b.id}`, `invoice:${b.id}`])
      expect(ix.docs.size).toBe(1)
    })

    it('a retried create keeps the fiscal settings of the first attempt', async () => {
      ix.faults.create = ['lost']
      const b = await job()
      await run(b.id)
      await settings({ vatRate: 23 })
      await run(b.id, later(DAY))
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED' })
      expect(Number((await stored(b.id)).vatRate)).toBe(6)
    })

    it('a finalize that was applied but never answered is read, not finalized again', async () => {
      ix.faults.finalize = ['lost']
      const b = await job()
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 1, failed: 0 })
      expect((await stored(b.id)).providerDocumentId).not.toBeNull()

      expect(await run(b.id, later(DAY))).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(ix.requests.map((r) => r.step)).toEqual(['create', 'finalize', 'read'])
      // Finalized in the earlier run: the document date is on record, not the day it was found
      expect(await stored(b.id)).toMatchObject({
        status: 'ISSUED',
        documentNumber: expect.any(String),
        issuedAt: new Date(lisbonDay(T0)),
      })
    })

    it('a finalize whose save failed is recovered through the read', async () => {
      const b = await job()
      const { id } = await stored(b.id)
      await db.$executeRawUnsafe(
        `ALTER TABLE invoices ADD CONSTRAINT t3_block CHECK (status <> 'ISSUED' OR id <> '${id}') NOT VALID`,
      )
      try {
        expect(await run(b.id)).toEqual({ issued: 0, retrying: 1, failed: 0 })
      } finally {
        await db.$executeRawUnsafe('ALTER TABLE invoices DROP CONSTRAINT t3_block')
      }
      // Refunded meanwhile: the document exists all the same and must be on record
      await db.booking.update({ where: { id: b.id }, data: { paymentStatus: 'REFUNDED' } })
      expect(await run(b.id, later(DAY))).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect([ix.count('create'), ix.count('finalize'), ix.docs.size]).toEqual([1, 1, 1])
      expect((await stored(b.id)).status).toBe('CREDIT_NOTE_REQUIRED')
    })

    it.each(['create', 'finalize'] as const)('a 5xx on %s goes through the same safe path', async (step) => {
      ix.faults[step] = [503]
      const b = await job()
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 1, failed: 0 })
      expect(await run(b.id, later(HOUR))).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(ix.docs.size).toBe(1)
      // Today's draft is not updated
      if (step === 'finalize') expect(steps()).toEqual(['create', 'finalize', 'read', 'finalize'])
    })

    it('a total mismatch is never finalized, and the owner is told once', async () => {
      ix.extraCents = 1
      const b = await job()
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'TOTAL_MISMATCH', lockedAt: null })
      expect(await run(b.id, later(DAY))).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(ix.count('finalize')).toBe(0)
      expect(await notices(b.id)).toBe(1)
    })

    it('a draft taxed at another rate is never finalized', async () => {
      const b = await job()
      ix.hooks.create = async () => {
        const request = ix.requests.at(-1)!.body!
        for (const item of request.invoice_receipt.items) item.tax.value = 23
      }
      await run(b.id)
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'TAX_MISMATCH' })
      expect(ix.count('finalize')).toBe(0)
    })

    it.each([
      ['another client’s tax number for a final consumer', {}, '501964843'],
      ['no tax number where the guest gave one', { fiscalTaxNumber: '501964843' }, ''],
      ['another tax number than the guest gave', { fiscalTaxNumber: '501964843' }, '999999990'],
    ])('a draft with %s is never finalized', async (_label, data, returned) => {
      const b = await job(data)
      // The provider may match an existing client by name
      ix.hooks.create = async () => {
        ix.requests.at(-1)!.body!.invoice_receipt.client.fiscal_id = returned
      }
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'CLIENT_MISMATCH' })
      expect(ix.count('finalize')).toBe(0)
    })

    it.each([
      ['a final consumer placeholder', {}, '999999990'],
      ['the tax number the guest gave', { fiscalTaxNumber: '501964843' }, '501964843'],
    ])('a draft with %s is finalized', async (_label, data, returned) => {
      const b = await job(data)
      ix.hooks.create = async () => {
        ix.requests.at(-1)!.body!.invoice_receipt.client.fiscal_id = returned
      }
      expect(await run(b.id)).toEqual({ issued: 1, retrying: 0, failed: 0 })
    })

    it('cuts a long guest name to what InvoiceXpress accepts', async () => {
      const b = await job({ guestName: 'N'.repeat(150) })
      expect(await run(b.id)).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(ix.requests[0].body!.invoice_receipt.client.name).toBe('N'.repeat(100))
    })

    it('a refund between draft and finalize is not finalized', async () => {
      const b = await job()
      ix.hooks.create = async () => {
        await db.booking.update({ where: { id: b.id }, data: { paymentStatus: 'REFUNDED' } })
      }
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'BOOKING_NOT_PAID' })
      expect(ix.count('finalize')).toBe(0)
    })

    it.each([
      ['a refunded booking', 'BOOKING_NOT_PAID', { paymentStatus: 'REFUNDED' }, {}],
      ['a cancelled booking', 'BOOKING_NOT_PAID', { status: 'CANCELLED' }, {}],
      ['a changed price', 'AMOUNT_CHANGED', { totalPrice: 700 }, {}],
      ['settings now of another owner', 'SETTINGS_OWNER', {}, { ownerId: 'other' }],
      ['no VAT rate', 'SETTINGS_INCOMPLETE', {}, { vatRate: null }],
      ['a 0 rate without exemption code', 'SETTINGS_INCOMPLETE', {}, { vatRate: 0 }],
    ])('%s is refused before any request (%s)', async (_label, code, change, config) => {
      const b = await job()
      await db.booking.update({ where: { id: b.id }, data: change as Prisma.BookingUpdateInput })
      await settings('ownerId' in config ? { ownerId: otherOwnerId } : config)
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: code })
      expect((await stored(b.id)).attemptLog).toMatchObject([{ step: 'PRECHECK', outcome: 'PERMANENT_ERROR' }])
      expect(ix.requests).toEqual([])
    })

    it.each([
      [422, 'rejected'],
      [401, 'unauthorized'],
    ])('HTTP %i fails at once with safe text', async (status, code) => {
      ix.faults.create = [status]
      const b = await job()
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
      const saved = await stored(b.id)
      expect(saved).toMatchObject({ status: 'FAILED', lastErrorCode: code, vatRate: null })
      expect(saved.attemptLog.at(-1)).toMatchObject({
        step: 'CREATE_DRAFT',
        outcome: 'PERMANENT_ERROR',
        httpStatus: status,
        errorCode: code,
      })
      expect(JSON.stringify(saved)).not.toContain('ix-test-key')
      expect(await notices(b.id)).toBe(1)
    })

    it('without an API key it fails and sends nothing', async () => {
      delete process.env.INVOICEXPRESS_API_KEY
      try {
        const b = await job()
        expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
        expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'not_configured' })
        expect(ix.requests).toEqual([])
      } finally {
        process.env.INVOICEXPRESS_API_KEY = 'ix-test-key'
      }
    })

    it('backs off exponentially and fails when the attempts are exhausted, telling the owner once', async () => {
      ix.faults.create = Array<Fault>(20).fill('down')
      const b = await job()
      const delays: number[] = []
      for (let attempt = 1; attempt < worker.MAX_ATTEMPTS; attempt++) {
        const now = later(attempt * DAY)
        expect(await run(b.id, now)).toEqual({ issued: 0, retrying: 1, failed: 0 })
        delays.push((await stored(b.id)).nextAttemptAt.getTime() - now.getTime())
      }
      expect(delays.slice(0, 3)).toEqual([delays[0], delays[0] * 2, delays[0] * 4])
      expect(await run(b.id, later(20 * DAY))).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await run(b.id, later(30 * DAY))).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', attempts: worker.MAX_ATTEMPTS })
      expect(ix.count('create')).toBe(worker.MAX_ATTEMPTS)
      expect(await notices(b.id)).toBe(1)
    })

    it.each(['create', 'finalize'] as const)(
      'an expired lock is recovered and the worker stuck on %s cannot overwrite',
      async (step) => {
        const b = await job()
        let release!: () => void
        let reached!: () => void
        const stuck = new Promise<void>((resolve) => (reached = resolve))
        ix.hooks[step] = () => {
          reached()
          return new Promise<void>((resolve) => (release = resolve))
        }
        const old = run(b.id)
        await stuck
        // Still locked: nobody else takes it
        expect(await run(b.id, later(1000))).toEqual({ issued: 0, retrying: 0, failed: 0 })
        expect(await run(b.id, later(11 * 60_000))).toEqual({ issued: 1, retrying: 0, failed: 0 })
        const winner = await stored(b.id)

        ix.faults[step] = [422]
        release()
        expect(await old).toEqual({ issued: 0, retrying: 0, failed: 0 })
        const after = await stored(b.id)
        expect({ ...after, attemptLog: [] }).toEqual({ ...winner, attemptLog: [] })
        expect(await notices(b.id)).toBe(0)
        expect(ix.docs.size).toBe(1)
      },
    )

    it('a worker that lost its lock while creating never finalizes', async () => {
      const b = await job()
      ix.hooks.create = async () => {
        await db.invoice.update({ where: { bookingId: b.id }, data: { lockedAt: later(1) } })
      }
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 0 })
      expect(ix.count('finalize')).toBe(0)
      expect((await stored(b.id)).providerDocumentId).toBeNull()
    })

    it('takes a bounded number of jobs and starts none past its deadline', async () => {
      const ids = [(await job()).id, (await job()).id, (await job()).id]
      const all = (extra: Record<string, unknown>) => worker.processInvoiceJobs({ bookingIds: ids, clock: () => T0, ...extra })
      expect(await all({ deadline: Date.now() - 1 })).toEqual({ issued: 0, retrying: 0, failed: 0, deferred: 3 })
      expect(ix.requests).toEqual([])
      expect(await all({ limit: 2 })).toEqual({ issued: 2, retrying: 0, failed: 0 })
    })
  })

  describe('document type', () => {
    it.each(['Invoice', 'SimplifiedInvoice'])('a draft of type %s is never finalized', async (type) => {
      const b = await job()
      ix.faults.finalize = ['down']
      await run(b.id)
      ix.requests = []
      documentOf(b.id).type = type
      expect(await run(b.id, later(HOUR))).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'DOCUMENT_TYPE' })
      expect(steps()).toEqual(['read'])
    })

    it('a wrong type on the new draft is never finalized and is saved as answered', async () => {
      const b = await job()
      ix.newType = 'Invoice'
      expect(await run(b.id)).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ lastErrorCode: 'DOCUMENT_TYPE', providerDocumentType: 'Invoice' })
      expect(ix.count('finalize')).toBe(0)
    })

    it('an answer without a type is issued, with no type saved', async () => {
      const b = await job()
      ix.newType = undefined
      expect(await run(b.id)).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect((await stored(b.id)).providerDocumentType).toBeNull()
    })
  })

  describe('document date', () => {
    /** A draft dated on T0 that the finalize never reached. */
    async function leftoverDraft() {
      const b = await job()
      ix.faults.finalize = ['down']
      await run(b.id)
      ix.requests = []
      return b
    }

    it('updates a draft of an earlier day, then finalizes it', async () => {
      const b = await leftoverDraft()
      const now = later(3 * DAY)
      expect(await run(b.id, now)).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(steps()).toEqual(['read', 'update', 'finalize'])
      const update = ix.requests[1].body!
      expect(update.proprietary_uid).toBeUndefined()
      expect(update.invoice_receipt).toMatchObject({
        date: lisbonDay(now),
        prices_include_tax: true,
        sequence_id: 7,
        client: { code: b.id },
        items: [{ unit_price: 380, tax: { value: 6 } }, { unit_price: 30, tax: { value: 6 } }],
      })
      expect(documentOf(b.id).date).toBe(lisbonDay(now))
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED', issuedAt: now })
    })

    it('a create found again days later is updated too', async () => {
      const b = await job()
      ix.faults.create = ['lost']
      await run(b.id)
      expect(await run(b.id, later(2 * DAY))).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(steps()).toEqual(['create', 'create', 'update', 'finalize'])
      expect(ix.docs.size).toBe(1)
    })

    it.each([
      ['lost', ['read', 'update', 'read', 'finalize']],
      ['down', ['read', 'update', 'read', 'update', 'finalize']],
    ] as const)('an update that is %s is recovered without a second document', async (fault, expected) => {
      const b = await leftoverDraft()
      ix.faults.update = [fault]
      expect(await run(b.id, later(DAY))).toEqual({ issued: 0, retrying: 1, failed: 0 })
      expect((await stored(b.id)).lastErrorCode).toBe('unknown_outcome')
      expect(await run(b.id, later(DAY + HOUR))).toEqual({ issued: 1, retrying: 0, failed: 0 })
      expect(steps()).toEqual(expected)
      expect(ix.docs.size).toBe(1)
    })

    it.each([
      ['TOTAL_MISMATCH', (doc: Doc) => (doc.totalCents += 1)],
      ['TAX_MISMATCH', (doc: Doc) => (doc.taxesCents += 100)],
      ['CLIENT_MISMATCH', (doc: Doc) => (doc.fiscalId = '501964843')],
      ['DOCUMENT_TYPE', (doc: Doc) => (doc.type = 'Invoice')],
      ['DATE_NOT_UPDATED', (doc: Doc) => (doc.date = '2020-01-01')],
    ])('checks the updated draft again: %s', async (code, spoil) => {
      const b = await leftoverDraft()
      // Applied after the update itself
      ix.afterUpdate = spoil
      expect(await run(b.id, later(DAY))).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: code })
      expect(ix.count('finalize')).toBe(0)
    })

    it('a refused update keeps the fiscal settings of the draft', async () => {
      const b = await leftoverDraft()
      ix.faults.update = [422]
      expect(await run(b.id, later(DAY))).toEqual({ issued: 0, retrying: 0, failed: 1 })
      expect(Number((await stored(b.id)).vatRate)).toBe(6)
      expect(ix.count('finalize')).toBe(0)
    })
  })

  const HOURS_6 = 6 * HOUR
  const waitOf = async (bookingId: string, now: Date) => (await stored(bookingId)).nextAttemptAt.getTime() - now.getTime()
  const messages = async (bookingId: string) =>
    (
      await db.notification.findMany({
        where: { userId: ownerId, data: { path: ['bookingId'], equals: bookingId } },
        select: { title: true, message: true },
      })
    ).map((n) => `${n.title} | ${n.message}`)
  const UNCONFIRMED =
    'Fatura por confirmar | Não foi possível confirmar se a fatura de Ana Sousa foi emitida. Verifique no InvoiceXpress antes de emitir outra fatura.'
  const set = (bookingId: string, data: Prisma.InvoiceUpdateInput) => db.invoice.update({ where: { bookingId }, data })
  const retrying = { issued: 0, retrying: 1, failed: 0 }
  const failed = { issued: 0, retrying: 0, failed: 1 }
  const issued = { issued: 1, retrying: 0, failed: 0 }
  const idle = { issued: 0, retrying: 0, failed: 0 }

  /** A job whose draft exists and whose finalize was never asked for. */
  async function drafted() {
    const b = await job()
    ix.faults.finalize = ['down']
    await run(b.id)
    await set(b.id, { finalizeRequestedAt: null })
    ix.requests = []
    return b
  }

  describe('ISSUED only with proof', () => {
    it('a finalize and a reread without a number go back to the queue', async () => {
      const b = await job()
      ix.numberless = ['finalize', 'read']
      expect(await run(b.id)).toEqual(retrying)
      expect(await stored(b.id)).toMatchObject({ status: 'RETRYING', lastErrorCode: 'NOT_CONFIRMED', documentNumber: null })
      expect(steps()).toEqual(['create', 'finalize', 'read'])
      // The recovery read without a number is no proof either
      expect(await run(b.id, later(HOUR))).toEqual(retrying)
      expect(await stored(b.id)).toMatchObject({ status: 'RETRYING', issuedAt: null })
      ix.numberless = []
      expect(await run(b.id, later(2 * HOUR))).toEqual(issued)
      expect(ix.count('finalize')).toBe(1)
    })

    it('a finalize answer without a number is completed by the reread', async () => {
      const b = await job()
      ix.numberless = ['finalize']
      expect(await run(b.id)).toEqual(issued)
      expect((await stored(b.id)).documentNumber).toEqual(expect.any(String))
    })

    it('a provider that still answers draft is never ISSUED', async () => {
      const b = await job()
      ix.finalizeStaysDraft = true
      expect(await run(b.id)).toEqual(retrying)
      expect(await stored(b.id)).toMatchObject({ status: 'RETRYING', lastErrorCode: 'NOT_CONFIRMED' })
    })
  })

  describe('unknown finalize outcome', () => {
    it('records the request before the call leaves', async () => {
      const b = await job()
      let requested: Date | null | undefined
      ix.hooks.finalize = async () => {
        requested = (await stored(b.id)).finalizeRequestedAt
      }
      await run(b.id)
      expect(requested).toEqual(T0)
    })

    it('a lost finalize on the last attempt is not reported as not issued', async () => {
      const b = await job()
      await set(b.id, { attempts: worker.MAX_ATTEMPTS - 1 })
      ix.faults.finalize = ['lost']
      expect(await run(b.id)).toEqual(retrying)
      expect(await stored(b.id)).toMatchObject({ status: 'RETRYING', lastErrorCode: 'FINALIZE_UNCONFIRMED' })
      expect(await waitOf(b.id, T0)).toBe(HOURS_6)
      expect(await messages(b.id)).toEqual([UNCONFIRMED])
      expect(await run(b.id, later(HOURS_6))).toEqual(issued)
      expect(await messages(b.id)).toEqual([UNCONFIRMED])
      expect(ix.count('finalize')).toBe(1)
    })

    it.each<Fault>(['down', 401, 422])(
      'a recovery read that keeps failing (%s) never ends in FAILED and notifies once',
      async (fault) => {
        const b = await job()
        ix.faults.finalize = ['lost']
        await run(b.id)
        ix.faults.read = Array<Fault>(20).fill(fault)
        for (let attempt = 2; attempt <= worker.MAX_ATTEMPTS + 3; attempt++) {
          expect(await run(b.id, later(attempt * DAY))).toEqual(retrying)
          const permanent = fault !== 'down'
          if (attempt < worker.MAX_ATTEMPTS) expect(await messages(b.id)).toEqual(permanent ? [UNCONFIRMED] : [])
        }
        expect(await stored(b.id)).toMatchObject({ status: 'RETRYING' })
        expect(await waitOf(b.id, later((worker.MAX_ATTEMPTS + 3) * DAY))).toBe(HOURS_6)
        expect(await messages(b.id)).toEqual([UNCONFIRMED])
        expect(ix.count('finalize')).toBe(1)
        ix.faults.read = []
        expect(await run(b.id, later(30 * DAY))).toEqual(issued)
      },
    )

    it('a finalize refused with 401 waits the maximum backoff instead of failing', async () => {
      const b = await job()
      ix.faults.finalize = [401]
      expect(await run(b.id)).toEqual(retrying)
      expect(await waitOf(b.id, T0)).toBe(HOURS_6)
    })

    /** 422 with the document in the given state. */
    async function refusedFinalize(status: Doc['status']) {
      const b = await job()
      ix.faults.finalize = [422]
      ix.hooks.finalize = async () => {
        documentOf(b.id).status = status
      }
      return b
    }

    it('a 422 on an already finalized document is read and recorded', async () => {
      const b = await refusedFinalize('settled')
      expect(await run(b.id)).toEqual(issued)
      expect(steps()).toEqual(['create', 'finalize', 'read'])
    })

    it('a 422 on a document that is still a draft fails, with the request cleared', async () => {
      const b = await refusedFinalize('draft')
      expect(await run(b.id)).toEqual(failed)
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'rejected', finalizeRequestedAt: null })
      expect(steps()).toEqual(['create', 'finalize', 'read'])
      expect((await stored(b.id)).attemptLog.filter((row) => row.step === 'FINALIZE')).toHaveLength(1)
    })

    it('a 422 whose read fails stays in the queue', async () => {
      const b = await refusedFinalize('draft')
      ix.faults.read = ['down']
      expect(await run(b.id)).toEqual(retrying)
      expect((await stored(b.id)).finalizeRequestedAt).not.toBeNull()
    })

    it.each(['canceled', 'deleted'] as const)('a read showing the document %s clears the request and fails', async (status) => {
      const b = await job()
      ix.faults.finalize = ['lost']
      await run(b.id)
      documentOf(b.id).status = status
      expect(await run(b.id, later(HOUR))).toEqual(failed)
      expect(await stored(b.id)).toMatchObject({ lastErrorCode: 'DOCUMENT_VOID', finalizeRequestedAt: null })
    })

    it('a void draft is never finalized', async () => {
      const b = await drafted()
      documentOf(b.id).status = 'deleted'
      expect(await run(b.id, later(HOUR))).toEqual(failed)
      expect(await stored(b.id)).toMatchObject({ lastErrorCode: 'DOCUMENT_VOID' })
      expect(ix.count('finalize')).toBe(0)
    })

    it('a worker that lost its lock just before finalizing never asks for it', async () => {
      const b = await drafted()
      ix.hooks.read = async () => {
        await set(b.id, { lockedAt: later(1) })
      }
      expect(await run(b.id, later(HOUR))).toEqual(idle)
      expect(ix.count('finalize')).toBe(0)
    })
  })

  describe('attempts cap of a worker that keeps dying', () => {
    /** The job as the last allowed attempt left it when its process died. */
    async function died(b: { id: string }, data: Prisma.InvoiceUpdateInput = {}) {
      await set(b.id, { status: 'PROCESSING', attempts: worker.MAX_ATTEMPTS, lockedAt: later(-DAY), nextAttemptAt: T0, ...data })
      ix.requests = []
    }

    it('fails without running again', async () => {
      const b = await job()
      await died(b)
      expect(await run(b.id)).toEqual(failed)
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'ATTEMPTS_EXHAUSTED' })
      expect(ix.requests).toEqual([])
      expect(await notices(b.id)).toBe(1)
    })

    it.each([
      ['finalized', 'settled', issued, ['read']],
      ['still a draft', 'draft', failed, ['read']],
    ] as const)('only reads when a finalize was requested and the document is %s', async (_label, status, result, expected) => {
      const b = await drafted()
      documentOf(b.id).status = status
      await died(b, { finalizeRequestedAt: later(-HOUR) })
      expect(await run(b.id)).toEqual(result)
      expect(steps()).toEqual(expected)
    })

    it('stays in the queue when that read fails', async () => {
      const b = await drafted()
      await died(b, { finalizeRequestedAt: T0 })
      ix.faults.read = ['down']
      expect(await run(b.id)).toEqual(retrying)
      expect(await messages(b.id)).toEqual([UNCONFIRMED])
    })
  })

  describe('midnight in Lisbon', () => {
    it('a run that crosses it moves the draft to the new day before finalizing', async () => {
      const b = await job()
      // 23:59:50 on 30 June in Lisbon, then 00:00:10
      let now = new Date('2031-06-30T22:59:50Z')
      ix.hooks.create = async () => {
        now = new Date('2031-06-30T23:00:10Z')
      }
      expect(await run(b.id, now, { clock: () => now })).toEqual(issued)
      expect(steps()).toEqual(['create', 'update', 'finalize'])
      expect(ix.requests[0].body!.invoice_receipt.date).toBe('2031-06-30')
      expect(documentOf(b.id).date).toBe('2031-07-01')
      expect((await stored(b.id)).issuedAt).toEqual(now)
    })
  })

  describe('fiscal settings of an unanswered create', () => {
    it('a later refusal does not clear them', async () => {
      const b = await job()
      ix.faults.create = ['lost', 422]
      await run(b.id)
      expect(await run(b.id, later(HOUR))).toEqual(failed)
      expect(await stored(b.id)).toMatchObject({ status: 'FAILED', seriesId: '7' })
      expect(Number((await stored(b.id)).vatRate)).toBe(6)
    })

    it('a create that made nothing releases them', async () => {
      const b = await job()
      ix.faults.create = [429]
      expect(await run(b.id)).toEqual(retrying)
      expect((await stored(b.id)).vatRate).toBeNull()
    })
  })

  describe('draft date update in the log', () => {
    it.each([
      ['', [], 'SUCCESS'],
      ['refused ', [422], 'PERMANENT_ERROR'],
    ])('a %supdate is logged under its own step', async (_label, faults, outcome) => {
      const b = await drafted()
      const before = (await stored(b.id)).attemptLog.length
      ix.faults.update = [...faults]
      await run(b.id, later(DAY))
      const rows = (await stored(b.id)).attemptLog.slice(before).map((a) => [a.step, a.outcome])
      expect(rows).toContainEqual(['UPDATE_DRAFT', outcome])
      expect(rows.filter(([step]) => step === 'FINALIZE')).toHaveLength(faults.length ? 0 : 1)
    })
  })

  describe('cancellation while the invoice is saved', () => {
    const CREDIT_NOTE = (number: string) =>
      `Nota de crédito necessária | A fatura ${number} de Ana Sousa foi emitida, mas a reserva está cancelada ou reembolsada. Emita a nota de crédito no InvoiceXpress.`

    it.each([
      ['cancelled', { status: 'CANCELLED' as const }],
      ['refunded', { paymentStatus: 'REFUNDED' as const }],
    ])('a booking %s during the finalize needs a credit note', async (_label, change) => {
      const b = await job()
      ix.hooks.finalize = async () => {
        await db.booking.update({ where: { id: b.id }, data: change })
      }
      expect(await run(b.id)).toEqual(issued)
      const id = ix.byUid.get(`invoice:${b.id}`)!
      expect(await stored(b.id)).toMatchObject({
        status: 'CREDIT_NOTE_REQUIRED',
        documentNumber: `${id}/T`,
        atcud: `ATCUD-${id}`,
        permalink: `https://example.test/doc/${id}`,
        seriesId: '7',
        seriesName: 'T',
        issuedAt: T0,
        lockedAt: null,
      })
      expect(await messages(b.id)).toEqual([CREDIT_NOTE(`${id}/T`)])
      expect(await run(b.id, later(DAY))).toEqual(idle)
      expect(await messages(b.id)).toHaveLength(1)
    })

    it('waits for a cancellation that holds the booking, then sees it', async () => {
      const b = await job()
      let cancelling!: Promise<unknown>
      ix.hooks.finalize = () =>
        new Promise<void>((locked) => {
          cancelling = db.$transaction(async (tx) => {
            await tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } })
            locked()
            await new Promise((resolve) => setTimeout(resolve, 500))
          })
        })
      expect(await run(b.id)).toEqual(issued)
      await cancelling
      expect((await stored(b.id)).status).toBe('CREDIT_NOTE_REQUIRED')
    })
  })

  it('stores a provider message without its URL', async () => {
    ix.faults.create = [422]
    ix.errorText = 'see https://api.example.test/x?api_key=ix-test-key now'
    const b = await job()
    await run(b.id)
    const saved = JSON.stringify(await stored(b.id))
    expect(saved).not.toContain('example.test')
    expect(saved).toContain('see [url] now')
  })

  it('starts no job that could outlive the deadline', async () => {
    const b = await job()
    const longest = 4 * 15_000
    expect(await run(b.id, T0, { deadline: Date.now() + longest - 1000 })).toEqual({ ...idle, deferred: 1 })
    expect(ix.requests).toEqual([])
    expect(await run(b.id, T0, { deadline: Date.now() + longest + 1000 })).toEqual(issued)
  })

  it('a payment confirmation that fails at commit leaves no job', async () => {
    const b = await booking(unpaid)
    await db.$executeRawUnsafe(
      `CREATE FUNCTION t3_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'commit refused'; END $$`,
    )
    await db.$executeRawUnsafe(
      `CREATE CONSTRAINT TRIGGER t3_commit AFTER UPDATE ON bookings DEFERRABLE INITIALLY DEFERRED
       FOR EACH ROW WHEN (NEW.id = '${b.id}') EXECUTE FUNCTION t3_refuse()`,
    )
    try {
      await expect(webhook(b)).rejects.toThrow()
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER t3_commit ON bookings')
      await db.$executeRawUnsafe('DROP FUNCTION t3_refuse')
    }
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('PENDING')
    expect(await invoice(b.id)).toBeNull()
  })

  /** Runs `work` while the database refuses any notice about the booking. */
  async function refusingNotices(bookingId: string, work: () => Promise<void>) {
    await db.$executeRawUnsafe(
      `CREATE FUNCTION t3_no_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no notice'; END $$`,
    )
    await db.$executeRawUnsafe(
      `CREATE TRIGGER t3_no_notice BEFORE INSERT ON notifications FOR EACH ROW
       WHEN (NEW.data->>'bookingId' = '${bookingId}') EXECUTE FUNCTION t3_no_notice()`,
    )
    try {
      await work()
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER t3_no_notice ON notifications')
      await db.$executeRawUnsafe('DROP FUNCTION t3_no_notice')
    }
  }

  describe('midnight during the draft update', () => {
    it('does not finalize with the day that just ended', async () => {
      const b = await drafted()
      let now = new Date('2031-06-30T22:59:50Z')
      ix.hooks.update = async () => {
        now = new Date('2031-06-30T23:00:10Z')
      }
      expect(await run(b.id, now, { clock: () => now })).toEqual(retrying)
      expect(await stored(b.id)).toMatchObject({ status: 'RETRYING', lastErrorCode: 'DATE_CHANGED' })
      expect(ix.count('finalize')).toBe(0)
      const next = new Date('2031-07-01T09:00:00Z')
      expect(await run(b.id, next)).toEqual(issued)
      expect(documentOf(b.id).date).toBe('2031-07-01')
    })

    it('does not finalize a booking refunded during the update', async () => {
      const b = await drafted()
      ix.hooks.update = async () => {
        await db.booking.update({ where: { id: b.id }, data: { paymentStatus: 'REFUNDED' } })
      }
      expect(await run(b.id, later(DAY))).toEqual(failed)
      expect(await stored(b.id)).toMatchObject({ lastErrorCode: 'BOOKING_NOT_PAID' })
      expect(ix.count('finalize')).toBe(0)
    })
  })

  describe('a state change and its notice are one', () => {
    it.each([
      ['failed job', 'FAILED', async () => void (ix.extraCents = 1)],
      ['unconfirmed finalize', 'RETRYING', async (id: string) => {
        await set(id, { attempts: worker.MAX_ATTEMPTS - 1 })
        ix.faults.finalize = ['lost']
      }],
      ['credit note', 'CREDIT_NOTE_REQUIRED', async (id: string) => {
        ix.hooks.finalize = async () => {
          await db.booking.update({ where: { id }, data: { status: 'CANCELLED' } })
        }
      }],
    ] as const)('a %s is not saved without its notice', async (_label, status, arrange) => {
      const b = await job()
      await arrange(b.id)
      await refusingNotices(b.id, async () => {
        await run(b.id)
        expect((await stored(b.id)).status).not.toBe(status)
        expect((await stored(b.id)).lastErrorCode).not.toBe('FINALIZE_UNCONFIRMED')
        expect(await notices(b.id)).toBe(0)
      })
      // Still unanswered, so an unconfirmed finalize stays unconfirmed
      if (status === 'RETRYING') ix.faults.read = ['down']
      // The worker is only loaded when the database is there
      await run(b.id, later(worker.LOCK_MS + HOUR))
      expect((await stored(b.id)).status).toBe(status)
      expect(await notices(b.id)).toBe(1)
    })
  })

  describe('a draft read soon after a finalize proves nothing', () => {
    const MINUTE = 60_000

    it.each(['answered 200 as a draft', 'never answered'])('keeps the request of a finalize %s', async (kind) => {
      const b = await job()
      if (kind === 'never answered') ix.faults.finalize = ['down']
      else ix.finalizeStaysDraft = true
      expect(await run(b.id)).toEqual(retrying)
      expect((await stored(b.id)).finalizeRequestedAt).toEqual(T0)

      expect(await run(b.id, later(9 * MINUTE))).toEqual(retrying)
      expect((await stored(b.id)).finalizeRequestedAt).toEqual(T0)
      expect(ix.count('finalize')).toBe(1)

      ix.finalizeStaysDraft = false
      expect(await run(b.id, later(HOUR))).toEqual(issued)
      expect(ix.count('finalize')).toBe(2)
    })
  })

  describe('one notice of an unknown outcome', () => {
    it('is sent at the first permanent error and never again', async () => {
      const b = await job()
      ix.faults.finalize = ['lost']
      await run(b.id)
      ix.faults.read = [401, 'down', 401]
      for (const attempt of [2, 3, 4]) await run(b.id, later(attempt * DAY))
      expect(await messages(b.id)).toEqual([UNCONFIRMED])
      expect((await stored(b.id)).lastErrorCode).toBe('FINALIZE_UNCONFIRMED')
    })
  })

  describe('a worker that dies on a read', () => {
    it('fails at the cap without reading again', async () => {
      const b = await drafted()
      await set(b.id, { status: 'PROCESSING', attempts: worker.MAX_ATTEMPTS, lockedAt: later(-DAY), nextAttemptAt: T0 })
      expect(await run(b.id)).toEqual(failed)
      expect(ix.requests).toEqual([])
      expect(await notices(b.id)).toBe(1)
    })

    it('tells the host before reading again when a finalize is pending', async () => {
      const b = await drafted()
      await set(b.id, {
        status: 'PROCESSING', attempts: worker.MAX_ATTEMPTS, lockedAt: later(-DAY), nextAttemptAt: T0,
        finalizeRequestedAt: T0,
      })
      let told: string[] = []
      ix.hooks.read = async () => {
        told = await messages(b.id)
      }
      await run(b.id)
      expect(told).toEqual([UNCONFIRMED])
    })
  })

  describe('manual issue', () => {
    const retry = async (bookingId: string) => worker.requestInvoiceIssue((await stored(bookingId)).id)

    it('releases a waiting job without calling the provider', async () => {
      await settings({ autoIssue: false })
      const b = await job()
      expect(await retry(b.id)).toBe(true)
      expect((await stored(b.id)).releasedAt).not.toBeNull()
      expect(ix.requests).toEqual([])
      // Already queued
      expect(await retry(b.id)).toBe(false)
      expect(await run(b.id)).toEqual(issued)
    })

    it('queues a failed job again, once for concurrent calls', async () => {
      const b = await job()
      ix.faults.create = [422]
      await run(b.id)
      const answers = await Promise.all([retry(b.id), retry(b.id), retry(b.id)])
      expect(answers.filter(Boolean)).toHaveLength(1)
      expect(await stored(b.id)).toMatchObject({
        status: 'PENDING', attempts: 0, lockedAt: null, lastErrorCode: null, lastErrorMessage: null,
      })
      expect(await run(b.id)).toEqual(issued)
    })

    it('releases a job stopped before the host ever released it', async () => {
      await settings({ autoIssue: false })
      const b = await job()
      await set(b.id, { status: 'FAILED' })
      expect(await retry(b.id)).toBe(true)
      expect((await stored(b.id)).releasedAt).not.toBeNull()
    })

    it('brings a retrying job forward, keeping its pending finalize', async () => {
      const b = await job()
      ix.faults.finalize = ['lost']
      await run(b.id)
      expect(await retry(b.id)).toBe(true)
      const saved = await stored(b.id)
      expect(saved).toMatchObject({ status: 'RETRYING', finalizeRequestedAt: T0 })
      expect(saved.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now())
    })

    it.each(['PENDING', 'PROCESSING', 'DRAFT_CREATED', 'ISSUED', 'CREDIT_NOTE_REQUIRED'] as const)(
      'refuses a %s job',
      async (status) => {
        const b = await job()
        await set(b.id, { status })
        const before = await stored(b.id)
        expect(await retry(b.id)).toBe(false)
        expect(await stored(b.id)).toEqual(before)
      },
    )

    it('refuses an unknown id', async () => {
      expect(await worker.requestInvoiceIssue('nope')).toBe(false)
    })

    /** A job given up with the settings of its first create frozen. */
    async function givenUp(fault: 'down' | 'lost', wrong: Record<string, unknown>) {
      await settings(wrong)
      const b = await job()
      await set(b.id, { attempts: worker.MAX_ATTEMPTS - 1 })
      ix.faults.create = [fault]
      await run(b.id)
      expect((await stored(b.id)).status).toBe('FAILED')
      ix.requests = []
      await settings()
      return b
    }

    it('replays a create that never arrived with the corrected settings', async () => {
      const b = await givenUp('down', { vatRate: 23 })
      expect(await retry(b.id)).toBe(true)
      expect(await run(b.id)).toEqual(issued)
      expect(Number((await stored(b.id)).vatRate)).toBe(6)
      expect(ix.requests[0].body!.invoice_receipt.items[0].tax.value).toBe(6)
      expect(ix.docs.size).toBe(1)
    })

    it('updates the earlier draft that comes back with the old values', async () => {
      const b = await givenUp('lost', { vatRate: 0, exemptionCode: 'M10', seriesId: '3' })
      await retry(b.id)
      expect(await run(b.id)).toEqual(issued)
      expect(steps()).toEqual(['create', 'update', 'finalize'])
      expect(ix.requests[1].body!.invoice_receipt).toMatchObject({ tax_exemption: 'M00', sequence_id: 7 })
      expect(documentOf(b.id)).toMatchObject({ sequenceId: 7, exemption: undefined })
      expect(ix.docs.size).toBe(1)
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED', seriesId: '7', exemptionCode: null })
    })

    it('updates a saved draft, also after a transient error of the update', async () => {
      await settings({ vatRate: 23 })
      const b = await job()
      ix.faults.finalize = [422]
      await run(b.id)
      await settings()
      await retry(b.id)
      ix.requests = []
      ix.faults.update = ['down']
      expect(await run(b.id)).toEqual(retrying)
      expect(await run(b.id, later(HOUR))).toEqual(issued)
      expect(steps()).toEqual(['read', 'update', 'read', 'update', 'finalize'])
      expect(Number((await stored(b.id)).vatRate)).toBe(6)
    })

    it('never updates a finalized document', async () => {
      const b = await drafted()
      documentOf(b.id).status = 'settled'
      await set(b.id, { status: 'FAILED' })
      await settings({ vatRate: 23 })
      await retry(b.id)
      expect(await run(b.id)).toEqual(issued)
      expect(steps()).toEqual(['read'])
      expect(Number((await stored(b.id)).vatRate)).toBe(6)
    })
  })

  describe('manual issue of a job past the cap', () => {
    it('really tries again, keeping the pending finalize and the single notice', async () => {
      const b = await job()
      await set(b.id, { attempts: worker.MAX_ATTEMPTS - 1 })
      ix.faults.finalize = ['down']
      await run(b.id)
      expect(await messages(b.id)).toEqual([UNCONFIRMED])

      expect(await worker.requestInvoiceIssue((await stored(b.id)).id)).toBe(true)
      expect(await stored(b.id)).toMatchObject({
        status: 'RETRYING', attempts: 0, finalizeRequestedAt: T0, lastErrorCode: 'FINALIZE_UNCONFIRMED',
      })
      ix.faults.read = [401]
      expect(await run(b.id, later(HOUR))).toEqual(retrying)
      expect(await messages(b.id)).toEqual([UNCONFIRMED])
      expect(await run(b.id, later(DAY))).toEqual(issued)
      expect(ix.count('finalize')).toBe(2)
    })
  })

  describe('a finalize that a read disproved', () => {
    it('lets a later unconfirmed finalize notify again', async () => {
      const b = await job()
      ix.faults.finalize = ['down', 'down']
      await run(b.id)
      ix.faults.read = [401]
      await run(b.id, later(HOUR))
      expect(await messages(b.id)).toEqual([UNCONFIRMED])

      // The draft proves the first one did not happen; the second is lost in turn
      expect(await run(b.id, later(DAY))).toEqual(retrying)
      expect((await stored(b.id)).lastErrorCode).toBe('unknown_outcome')
      expect(ix.count('finalize')).toBe(2)
      ix.faults.read = [401]
      await run(b.id, later(2 * DAY))
      expect(await messages(b.id)).toEqual([UNCONFIRMED, UNCONFIRMED])
    })
  })

  describe('series', () => {
    const retry = async (bookingId: string) => worker.requestInvoiceIssue((await stored(bookingId)).id)
    const NONE = { seriesId: null, seriesName: null }
    const refusal = async (bookingId: string) => (await stored(bookingId)).lastErrorCode

    /** A job given up with a draft, or a lost create, sent in series 3. */
    async function sentInSeries(kind: 'saved draft' | 'lost create' | 'create never arrived') {
      await settings({ seriesId: '3' })
      const b = await job()
      if (kind === 'saved draft') ix.faults.finalize = [422]
      else {
        await set(b.id, { attempts: worker.MAX_ATTEMPTS - 1 })
        ix.faults.create = [kind === 'lost create' ? 'lost' : 'down']
      }
      await run(b.id)
      expect((await stored(b.id)).status).toBe('FAILED')
      ix.requests = []
      return b
    }

    it.each(['saved draft', 'lost create'] as const)(
      'never finalizes a %s in a series the settings no longer have',
      async (kind) => {
        const b = await sentInSeries(kind)
        await settings(NONE)
        for (const day of [1, 2]) {
          await retry(b.id)
          expect(await run(b.id, later(day * DAY))).toEqual(failed)
          expect(await refusal(b.id)).toBe('SERIES_REMOVED')
        }
        expect([ix.count('update'), ix.count('finalize')]).toEqual([0, 0])
        expect((await stored(b.id)).lastErrorMessage).toContain('series')
        // Naming a series again moves the draft into it
        await settings()
        await retry(b.id)
        expect(await run(b.id, later(3 * DAY))).toEqual(issued)
        expect(documentOf(b.id).sequenceId).toBe(7)
        expect((await stored(b.id)).seriesId).toBe('7')
      },
    )

    it('issues a create that never arrived in the default series once none is named', async () => {
      const b = await sentInSeries('create never arrived')
      await settings(NONE)
      await retry(b.id)
      expect(await run(b.id)).toEqual(issued)
      expect(ix.requests[0].body!.invoice_receipt.sequence_id).toBeUndefined()
      // Named as the other invoices of that series are
      expect(await stored(b.id)).toMatchObject({ seriesId: '7', seriesName: 'T' })
    })

    it('never finalizes a draft in another series than the settings name', async () => {
      const b = await job()
      ix.hooks.create = async () => {
        ix.requests.at(-1)!.body!.invoice_receipt.sequence_id = 9
      }
      expect(await run(b.id)).toEqual(failed)
      expect(await refusal(b.id)).toBe('SERIES_MISMATCH')
      expect(ix.count('finalize')).toBe(0)
    })

    it('never finalizes when the update kept the old series', async () => {
      const b = await drafted()
      ix.afterUpdate = (doc) => (doc.sequenceId = 9)
      expect(await run(b.id, later(DAY))).toEqual(failed)
      expect(await refusal(b.id)).toBe('SERIES_MISMATCH')
      expect(ix.count('finalize')).toBe(0)
    })

    it('records a finalized document whatever its series', async () => {
      const b = await drafted()
      Object.assign(documentOf(b.id), { status: 'settled', sequenceId: 9 })
      expect(await run(b.id, later(HOUR))).toEqual(issued)
      expect((await stored(b.id)).seriesId).toBe('9')
    })
  })

  describe("the name of the account's default series", () => {
    let series = 40
    beforeEach(async () => {
      await settings({ seriesId: null, seriesName: null })
      // Earlier tests leave series the account does not list: they would be asked for again
      await db.invoice.updateMany({ where: { booking: { propertyId }, seriesName: null }, data: { seriesName: 'OLD' } })
      // A series no invoice of this run has named yet
      Object.assign(account, { asked: 0, down: false, series: [++series] })
    })

    async function issuedInDefault() {
      const b = await job()
      // The provider puts the document in its default series
      ix.hooks.finalize = async () => {
        documentOf(b.id).sequenceId = series
      }
      expect(await run(b.id)).toEqual(issued)
      return b
    }
    const lookup = (timeLeft = 15_000 + 1_000) => worker.nameIssuedSeries({ deadline: Date.now() + timeLeft })
    const nameOf = async (bookingId: string) => (await stored(bookingId)).seriesName

    it('is not asked for while the jobs run, then once for all invoices of the series', async () => {
      const first = await issuedInDefault()
      const second = await issuedInDefault()
      expect(account.asked).toBe(0)
      await lookup()
      expect(account.asked).toBe(1)
      expect([await nameOf(first.id), await nameOf(second.id)]).toEqual([`S${series}`, `S${series}`])
      await lookup()
      expect(account.asked).toBe(1)
    })

    it('is copied from another invoice as soon as one is issued, without asking', async () => {
      await issuedInDefault()
      await lookup()
      const later = await issuedInDefault()
      expect(await nameOf(later.id)).toBe(`S${series}`)
      expect(account.asked).toBe(1)
    })

    it('is not asked for when the time left does not cover a request', async () => {
      const b = await issuedInDefault()
      await lookup(15_000 - 100)
      expect(account.asked).toBe(0)
      await lookup()
      expect(await nameOf(b.id)).toBe(`S${series}`)
    })

    it('changes nothing when it fails, and a later run succeeds', async () => {
      const b = await issuedInDefault()
      const before = await stored(b.id)
      account.down = true
      await expect(lookup()).resolves.toBeUndefined()
      expect(await stored(b.id)).toEqual(before)
      account.down = false
      await lookup()
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED', seriesName: `S${series}` })
    })
  })

  describe('trigger after a payment', () => {
    it('calls InvoiceXpress only after the webhook has answered', async () => {
      const b = await booking(unpaid)
      await webhook(b)
      expect(ix.requests).toEqual([])
      expect((await stored(b.id)).status).toBe('PENDING')

      await Promise.all(mockAfter.map((work) => work()))
      expect(await stored(b.id)).toMatchObject({ status: 'ISSUED' })
    })
  })
})
