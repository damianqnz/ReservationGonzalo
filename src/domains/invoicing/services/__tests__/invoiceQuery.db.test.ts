/**
 * @jest-environment node
 *
 * Dashboard queries of invoices against a real Postgres. Runs only against the throwaway database
 * on localhost:55432; skipped elsewhere.
 */
import type { InvoiceStatus } from '@/generated/prisma/client'
import type { InvoiceListFilters } from '@/domains/invoicing/validations/dashboardSchema'

const mockRun = `qry${Date.now().toString(36)}`

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('resend', () => ({ Resend: jest.fn() }))
jest.mock('react-email', () => ({}))
jest.mock('next-intl', () => ({ createTranslator: () => (key: string) => key }))

const describeDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip

describeDb('invoice dashboard queries on a real database', () => {
  let db: typeof import('@/shared/lib/db').db
  let query: typeof import('../invoiceQueryService')
  let worker: typeof import('../invoiceWorker')
  let delivery: typeof import('../invoiceDeliveryService')
  /** Its own owner, so the invoices whose state the tests change stay out of the lists above */
  let ownerC: { id: string; role: string }
  let ownerA: { id: string; role: string }
  let ownerB: { id: string; role: string }
  const admin = { id: 'admin-x', role: 'ADMIN' }
  const propertyIds: string[] = []
  const ids: Record<string, string> = {}
  let n = 0

  interface Seed {
    status?: InvoiceStatus
    customerName?: string
    customerEmail?: string
    taxNumber?: string
    seriesId?: string
    seriesName?: string
    issuedAt?: string
    createdAt?: string
    documentNumber?: string
    permalink?: string
    releasedAt?: string
  }

  async function seed(key: string, propertyId: string, data: Seed = {}) {
    n += 1
    const booking = await db.booking.create({
      data: {
        confirmationCode: `${mockRun}-${key}`.toUpperCase(),
        propertyId,
        guestName: 'Guest',
        guestEmail: 'guest@x.test',
        guestCount: 2,
        checkIn: new Date('2026-05-01T00:00:00Z'),
        checkOut: new Date('2026-05-04T00:00:00Z'),
        nights: 3,
        pricePerNight: 100,
        totalPrice: 300,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
      },
    })
    const invoice = await db.invoice.create({
      data: {
        bookingId: booking.id,
        idempotencyKey: `invoice:${booking.id}`,
        status: data.status ?? 'PENDING',
        customerName: data.customerName ?? `${mockRun} ${key}`,
        customerEmail: data.customerEmail ?? `${key}@${mockRun}.test`,
        customerTaxNumber: data.taxNumber,
        accommodationCents: 27000,
        cleaningFeeCents: 3000,
        totalCents: 30000,
        seriesId: data.seriesId,
        seriesName: data.seriesName,
        documentNumber: data.documentNumber,
        providerDocumentId: data.documentNumber ? String(1000 + n) : null,
        permalink: data.permalink,
        releasedAt: data.releasedAt ? new Date(data.releasedAt) : null,
        issuedAt: data.issuedAt ? new Date(data.issuedAt) : null,
        createdAt: new Date(data.createdAt ?? `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`),
        // Never due, so no delivery run of a suite beside this one takes it
        nextAttemptAt: new Date('2099-01-01T00:00:00Z'),
      },
    })
    ids[key] = invoice.id
  }

  beforeAll(async () => {
    ;({ db } = await import('@/shared/lib/db'))
    query = await import('../invoiceQueryService')
    worker = await import('../invoiceWorker')
    delivery = await import('../invoiceDeliveryService')
    for (const name of ['a', 'b', 'c']) {
      const user = await db.user.create({ data: { email: `${mockRun}-${name}@a.test`, role: 'OWNER' } })
      if (name === 'a') ownerA = { id: user.id, role: 'OWNER' }
      else if (name === 'b') ownerB = { id: user.id, role: 'OWNER' }
      else ownerC = { id: user.id, role: 'OWNER' }
      const property = await db.property.create({
        data: {
          ownerId: user.id, title: `Casa ${name}`, slug: `${mockRun}-${name}`, description: 'x', address: 'x',
          city: 'Lisboa', pricePerNight: 100,
        },
      })
      propertyIds.push(property.id)
    }
    const [a, b, c] = propertyIds
    await seed('flags', c, { status: 'ISSUED' })
    await seed('markers', c, { status: 'ISSUED' })

    // Summer: Lisbon is UTC+1, so 10 July runs from 09T23:00Z to 10T23:00Z
    await seed('before', a, { status: 'ISSUED', issuedAt: '2026-07-09T22:59:59.999Z', documentNumber: 'A/1', seriesId: '1', seriesName: 'A' })
    await seed('first', a, {
      status: 'ISSUED', issuedAt: '2026-07-09T23:00:00.000Z', documentNumber: 'A/2', seriesId: '1', seriesName: 'A',
      customerName: `${mockRun} Maria Silva`, customerEmail: `maria@${mockRun}.test`, taxNumber: '123456789',
      permalink: 'https://x.app.invoicexpress.com/documents/SECRETPERMALINK',
    })
    await seed('last', a, { status: 'ISSUED', issuedAt: '2026-07-10T22:59:59.999Z', documentNumber: 'B/1', seriesId: '2', seriesName: 'B' })
    await seed('after', a, { status: 'ISSUED', issuedAt: '2026-07-10T23:00:00.000Z', documentNumber: 'B/2', seriesId: '2', seriesName: 'B' })
    // Not issued yet: dated by creation. Winter: Lisbon is UTC
    await seed('winter', a, { status: 'FAILED', createdAt: '2026-01-15T00:00:00.000Z' })
    await seed('winterNext', a, { status: 'PENDING', createdAt: '2026-01-16T00:00:00.000Z' })
    // Issued on another day than created: only the issue date counts
    await seed('late', a, { status: 'CREDIT_NOTE_REQUIRED', createdAt: '2026-01-15T12:00:00.000Z', issuedAt: '2026-03-01T12:00:00.000Z', documentNumber: 'A/3', seriesId: '1', seriesName: 'A' })
    await seed('foreign', b, { status: 'ISSUED', issuedAt: '2026-07-10T12:00:00.000Z', documentNumber: 'Z/1', seriesId: '9', seriesName: 'Z' })

    await db.invoiceAttempt.createMany({
      data: [
        { invoiceId: ids.winter, step: 'PRECHECK', outcome: 'SUCCESS', createdAt: new Date('2099-01-15T01:00:00Z') },
        { invoiceId: ids.winter, step: 'CREATE_DRAFT', outcome: 'RETRYABLE_ERROR', errorCode: 'temporary', message: 'older', httpStatus: 503, createdAt: new Date('2099-01-15T02:00:00Z') },
        { invoiceId: ids.winter, step: 'CREATE_DRAFT', outcome: 'PERMANENT_ERROR', errorCode: 'rejected', message: 'newer', createdAt: new Date('2099-01-15T03:00:00Z') },
        { invoiceId: ids.foreign, step: 'FETCH_PDF', outcome: 'RETRYABLE_ERROR', errorCode: 'temporary', message: 'foreign', createdAt: new Date('2099-01-15T04:00:00Z') },
      ],
    })
  })

  afterAll(async () => {
    if (!ownerA || !ownerB) return
    const where = { booking: { propertyId: { in: propertyIds } } }
    await db.invoiceAttempt.deleteMany({ where: { invoice: where } })
    await db.invoice.deleteMany({ where })
    await db.booking.deleteMany({ where: { propertyId: { in: propertyIds } } })
    await db.property.deleteMany({ where: { id: { in: propertyIds } } })
    await db.user.deleteMany({ where: { id: { in: [ownerA.id, ownerB.id, ownerC.id] } } })
    await db.$disconnect()
  })

  const page = (number = 1, pageSize = 20) => ({ page: number, pageSize, skip: (number - 1) * pageSize })
  const keyOf = (id: string) => Object.keys(ids).find((key) => ids[key] === id)
  const found = async (filters: InvoiceListFilters, user = ownerA) =>
    (await query.listInvoices(user, filters, page())).invoices.map((invoice) => keyOf(invoice.id)).sort()

  it.each(['%', '_', '\\', 'M%a', 'Mari_'])('takes %s literally in the customer and booking filters', async (text) => {
    expect(await found({ customer: text })).toEqual([])
    expect(await found({ booking: text })).toEqual([])
  })

  it('finds the wildcard characters where they are', async () => {
    const set = (customerName: string) => db.invoice.update({ where: { id: ids.first }, data: { customerName } })
    const { customerName } = await db.invoice.findUniqueOrThrow({ where: { id: ids.first } })
    try {
      await set(`${mockRun} 100%_a\\b`)
      expect(await found({ customer: '100%_a\\b' })).toEqual(['first'])
    } finally {
      await set(customerName)
    }
  })

  const ALL_A = ['after', 'before', 'first', 'last', 'late', 'winter', 'winterNext']

  it('lists only the invoices of the caller, and every invoice for an ADMIN', async () => {
    expect(await found({})).toEqual(ALL_A)
    expect(await found({}, ownerB)).toEqual(['foreign'])
    expect(await found({ booking: mockRun }, admin)).toEqual([...ALL_A, 'flags', 'foreign', 'markers'].sort())
  })

  it.each<[string, InvoiceListFilters, string[]]>([
    ['status', { status: 'ISSUED' }, ['after', 'before', 'first', 'last']],
    ['a Lisbon summer day, by issue date', { from: '2026-07-10', to: '2026-07-10' }, ['first', 'last']],
    ['from only', { from: '2026-07-11' }, ['after']],
    ['to only', { to: '2026-01-15' }, ['winter']],
    ['a Lisbon winter day, by creation date when not issued', { from: '2026-01-15', to: '2026-01-15' }, ['winter']],
    ['the issue date and not the creation date of an issued one', { from: '2026-03-01', to: '2026-03-01' }, ['late']],
    ['customer name, any case', { customer: 'maria SILVA' }, ['first']],
    ['customer email', { customer: `MARIA@${mockRun}` }, ['first']],
    ['customer tax number', { customer: '23456' }, ['first']],
    ['booking code, any case', { booking: `${mockRun}-winternext` }, ['winterNext']],
    ['series', { series: '2' }, ['after', 'last']],
  ])('filters by %s', async (_name, filters, expected) => {
    expect(await found(filters)).toEqual([...expected].sort())
  })

  it('combines every filter', async () => {
    const all: InvoiceListFilters = {
      status: 'ISSUED', from: '2026-07-10', to: '2026-07-10', customer: 'maria', booking: `${mockRun}-first`, series: '1',
    }
    expect(await found(all)).toEqual(['first'])
    expect(await found({ ...all, series: '2' })).toEqual([])
    expect(await found({ ...all, status: 'FAILED' })).toEqual([])
    expect(await found(all, ownerB)).toEqual([])
  })

  it('paginates newest first', async () => {
    const first = await query.listInvoices(ownerA, {}, page(1, 3))
    const third = await query.listInvoices(ownerA, {}, page(3, 3))
    expect([first.total, first.page, first.pageSize, first.totalPages]).toEqual([7, 1, 3, 3])
    expect(first.invoices).toHaveLength(3)
    expect(third.invoices).toHaveLength(1)
    const dates = (await query.listInvoices(ownerA, {}, page())).invoices.map((invoice) => invoice.createdAt)
    expect(dates).toEqual([...dates].sort().reverse())
  })

  it('counts statuses and lists series of the caller only, whatever the filters', async () => {
    const result = await query.listInvoices(ownerA, { status: 'FAILED' }, page())
    expect(result.statusCounts).toEqual({
      PENDING: 1, PROCESSING: 0, DRAFT_CREATED: 0, RETRYING: 0, ISSUED: 4, FAILED: 1, CREDIT_NOTE_REQUIRED: 1,
    })
    expect(result.series).toEqual([{ id: '1', name: 'A' }, { id: '2', name: 'B' }])
  })

  it('gives each row what the view needs and never the permalink', async () => {
    const result = await query.listInvoices(ownerA, { booking: `${mockRun}-first` }, page())
    expect(result.invoices[0]).toEqual({
      id: ids.first,
      status: 'ISSUED',
      documentNumber: 'A/2',
      pdfStatus: 'PENDING',
      emailStatus: 'PENDING',
      customerName: `${mockRun} Maria Silva`,
      bookingId: expect.any(String),
      bookingCode: `${mockRun}-first`.toUpperCase(),
      checkIn: '2026-05-01',
      checkOut: '2026-05-04',
      propertyTitle: 'Casa a',
      totalCents: 30000,
      netCents: null,
      currency: 'EUR',
      issuedAt: '2026-07-09T23:00:00.000Z',
      createdAt: expect.any(String),
      series: { id: '1', name: 'A' },
      lastError: null,
      actions: { issue: false, retry: false, resend: false, pdf: true, open: true },
    })
    expect(JSON.stringify(result)).not.toMatch(/SECRETPERMALINK|invoicexpress\.com/)
  })

  it('gives the amount without VAT once the rate is known', async () => {
    const netOf = async () => {
      const list = await query.listInvoices(ownerA, { booking: `${mockRun}-winter` }, page())
      const detail = await query.getInvoice(ownerA, ids.winter, page())
      return [list.invoices.find((row) => row.id === ids.winter)?.netCents, detail?.netCents]
    }
    await db.invoice.update({ where: { id: ids.winter }, data: { vatRate: 6 } })
    // 270.00 and 30.00 with 6% included, rounded per line
    expect(await netOf()).toEqual([28302, 28302])
    await db.invoice.update({ where: { id: ids.winter }, data: { vatRate: null } })
    expect(await netOf()).toEqual([null, null])
  })

  it('returns the detail with fiscal data, amounts and a paginated attempt log', async () => {
    const detail = await query.getInvoice(ownerA, ids.winter, page(1, 2))
    expect(detail).toMatchObject({
      id: ids.winter,
      customer: { name: `${mockRun} winter`, email: `winter@${mockRun}.test`, taxNumber: null, country: null },
      amounts: { accommodationCents: 27000, cleaningFeeCents: 3000, totalCents: 30000, currency: 'EUR', vatRate: null, exemptionCode: null },
      atcud: null,
      attempts: { total: 3, page: 1, pageSize: 2, totalPages: 2 },
    })
    expect(detail?.attempts.items.map((attempt) => attempt.message)).toEqual(['newer', 'older'])
    const first = await query.getInvoice(ownerA, ids.first, page())
    expect(JSON.stringify(first)).not.toMatch(/SECRETPERMALINK|invoicexpress\.com/)
  })

  it('answers the same for a foreign and a missing invoice, and lets an ADMIN read any', async () => {
    expect(await query.getInvoice(ownerA, ids.foreign, page())).toBeNull()
    expect(await query.getInvoice(ownerA, 'missing', page())).toBeNull()
    expect(await query.findInvoice(ownerA, ids.foreign)).toBeNull()
    expect(await query.getInvoiceDocumentLink(ownerA, ids.foreign)).toBeNull()
    expect((await query.getInvoice(admin, ids.foreign, page()))?.id).toBe(ids.foreign)
  })

  it('lists failed attempts across the invoices of the caller, newest first', async () => {
    const own = await query.listInvoiceErrors(ownerA, page())
    expect(own.errors.map((error) => error.message)).toEqual(['newer', 'older'])
    expect(own.errors[1]).toEqual({
      id: expect.any(String),
      createdAt: '2099-01-15T02:00:00.000Z',
      step: 'CREATE_DRAFT',
      outcome: 'RETRYABLE_ERROR',
      httpStatus: 503,
      errorCode: 'temporary',
      message: 'older',
      invoiceId: ids.winter,
      documentNumber: null,
      customerName: `${mockRun} winter`,
      bookingId: expect.any(String),
      bookingCode: `${mockRun}-winter`.toUpperCase(),
    })
    const second = await query.listInvoiceErrors(ownerA, page(2, 1))
    expect([second.total, second.totalPages, second.errors[0].message]).toEqual([2, 2, 'older'])
    const all = await query.listInvoiceErrors(admin, page(1, 100))
    expect(all.errors.map((error) => error.message)).toEqual(expect.arrayContaining(['foreign', 'newer']))
  })

  const STATUSES: InvoiceStatus[] = [
    'PENDING', 'PROCESSING', 'DRAFT_CREATED', 'RETRYING', 'ISSUED', 'FAILED', 'CREDIT_NOTE_REQUIRED',
  ]
  const combinations = STATUSES.flatMap((status) =>
    [null, new Date('2026-01-01T00:00:00Z')].flatMap((releasedAt) =>
      (['PENDING', 'READY', 'FAILED'] as const).flatMap((pdfStatus) =>
        (['PENDING', 'SENT', 'FAILED'] as const).map((emailStatus) => ({
          name: `${status}, ${releasedAt ? 'released' : 'held'}, pdf ${pdfStatus}, email ${emailStatus}`,
          state: { status, releasedAt, pdfStatus, emailStatus },
        })),
      ),
    ),
  )

  it.each(combinations)('flags match what the actions accept: $name', async ({ state }) => {
    const put = () => db.invoice.update({ where: { id: ids.flags }, data: state })
    await put()
    const { actions } = (await query.getInvoice(ownerC, ids.flags, page()))!
    const issued = await worker.requestInvoiceIssue(ids.flags)
    await put()
    const delivered = await delivery.requestInvoiceDelivery(ids.flags)
    // Nothing is left for the run of another suite to claim
    await db.invoice.update({ where: { id: ids.flags }, data: { status: 'ISSUED', releasedAt: null, emailStatus: 'SENT' } })

    expect({ issue: actions.issue || actions.retry, resend: actions.resend }).toEqual({ issue: issued, resend: delivered })
    expect(actions.issue && actions.retry).toBe(false)
  })

  const bookings = [
    { paymentStatus: 'PAID', status: 'CONFIRMED' },
    { paymentStatus: 'PAID', status: 'CANCELLED' },
    { paymentStatus: 'REFUNDED', status: 'CONFIRMED' },
    { paymentStatus: 'UNPAID', status: 'PENDING' },
  ] as const
  const issueCombinations = STATUSES.flatMap((status) =>
    [null, new Date('2026-01-01T00:00:00Z')].flatMap((releasedAt) =>
      [null, new Date('2026-01-02T00:00:00Z')].flatMap((finalizeRequestedAt) =>
        bookings.map((booking) => ({
          name: `${status}, ${releasedAt ? 'released' : 'held'}, finalize ${finalizeRequestedAt ? 'pending' : 'none'}, ${booking.paymentStatus} ${booking.status}`,
          state: { status, releasedAt, finalizeRequestedAt },
          booking,
        })),
      ),
    ),
  )

  it.each(issueCombinations)('issue follows the booking: $name', async ({ state, booking }) => {
    const { bookingId } = await db.invoice.update({ where: { id: ids.flags }, data: state })
    await db.booking.update({ where: { id: bookingId }, data: booking })
    const { actions } = (await query.getInvoice(ownerC, ids.flags, page()))!
    const issued = await worker.requestInvoiceIssue(ids.flags)
    const after = await db.invoice.findUniqueOrThrow({ where: { id: ids.flags } })
    await db.invoice.update({
      where: { id: ids.flags },
      data: { status: 'ISSUED', releasedAt: null, finalizeRequestedAt: null },
    })
    await db.booking.update({ where: { id: bookingId }, data: { paymentStatus: 'PAID', status: 'CONFIRMED' } })

    const payable = booking.paymentStatus === 'PAID' && booking.status !== 'CANCELLED'
    const queueable =
      state.status === 'FAILED' || state.status === 'RETRYING' || (state.status === 'PENDING' && !state.releasedAt)
    expect(issued).toBe(queueable && (payable || state.finalizeRequestedAt !== null))
    expect(actions.issue || actions.retry).toBe(issued)
    if (!issued) expect(after).toMatchObject(state)
  })

  it('keeps the markers of the services out of the error log, and in the attempt log', async () => {
    const id = ids.markers
    await db.invoiceAttempt.deleteMany({ where: { invoiceId: id } })
    const { bookingId } = await db.invoice.findUniqueOrThrow({ where: { id }, select: { bookingId: true } })
    const messages = async () =>
      (await query.listInvoiceErrors(ownerC, page(1, 100))).errors
        .filter((error) => error.invoiceId === id)
        .map((error) => error.errorCode)

    // SETTINGS_REFRESH
    await db.invoice.update({ where: { id }, data: { status: 'FAILED' } })
    await worker.requestInvoiceIssue(id)
    // DELIVERY_REQUESTED
    await db.invoice.update({ where: { id }, data: { status: 'ISSUED', releasedAt: null, emailStatus: 'FAILED' } })
    await delivery.requestInvoiceDelivery(id)
    // PDF_GENERATING
    await db.invoice.update({ where: { id }, data: { providerDocumentId: '55', documentNumber: 'M/1' } })
    process.env.INVOICEXPRESS_API_KEY = 'ix-test-key'
    const realFetch = global.fetch
    global.fetch = (async () => new Response('', { status: 202 })) as typeof fetch
    // Without a configured sender no PDF is asked for
    const { RESEND_API_KEY, RESEND_FROM_EMAIL } = process.env
    Object.assign(process.env, { RESEND_API_KEY: 're_test_dummy', RESEND_FROM_EMAIL: 'dummy@example.test' })
    try {
      expect(await delivery.processInvoiceDeliveries({ bookingIds: [bookingId] })).toMatchObject({ waiting: 1 })
    } finally {
      global.fetch = realFetch
      // Assigning undefined would store the text "undefined"
      if (RESEND_API_KEY === undefined) delete process.env.RESEND_API_KEY
      else process.env.RESEND_API_KEY = RESEND_API_KEY
      if (RESEND_FROM_EMAIL === undefined) delete process.env.RESEND_FROM_EMAIL
      else process.env.RESEND_FROM_EMAIL = RESEND_FROM_EMAIL
    }
    await db.invoice.update({ where: { id }, data: { providerDocumentId: null } })
    // SEND_UNCONFIRMED, while its send is still running
    await db.invoice.update({ where: { id }, data: { lockedAt: new Date() } })
    await db.invoiceAttempt.create({
      data: { invoiceId: id, step: 'SEND_EMAIL', outcome: 'RETRYABLE_ERROR', errorCode: 'SEND_UNCONFIRMED' },
    })

    expect(await messages()).toEqual([])
    const logged = (await query.getInvoice(ownerC, id, page()))!.attempts.items.map((attempt) => attempt.errorCode)
    expect(logged.sort()).toEqual(['DELIVERY_REQUESTED', 'PDF_GENERATING', 'SEND_UNCONFIRMED', 'SETTINGS_REFRESH'])

    // Left behind by a send nobody is running any more, it is an error
    await db.invoice.update({ where: { id }, data: { lockedAt: new Date(Date.now() - worker.LOCK_MS - 1000) } })
    expect(await messages()).toEqual(['SEND_UNCONFIRMED'])
    await db.invoice.update({ where: { id }, data: { lockedAt: null } })
    expect(await messages()).toEqual(['SEND_UNCONFIRMED'])
  })
})
