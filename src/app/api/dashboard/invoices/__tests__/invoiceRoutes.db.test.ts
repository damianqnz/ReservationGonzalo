/**
 * @jest-environment node
 *
 * Invoice dashboard routes against a real Postgres, with the job and delivery runs and the PDF faked.
 * Runs only against the throwaway database on localhost:55432; skipped elsewhere.
 */
import { NextRequest } from 'next/server'
import type { InvoiceStatus } from '@/generated/prisma/client'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'

const mockRun = `rte${Date.now().toString(36)}`
const mockAuth = jest.fn()
const mockAfter = jest.fn()
const mockProcessJobs = jest.fn()
const mockProcessDeliveries = jest.fn()
const mockGetPdf = jest.fn()
const mockLogError = jest.fn()

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (work: () => Promise<unknown>) => mockAfter(work),
}))
jest.mock('@/shared/lib/auth', () => ({ auth: () => mockAuth() }))
jest.mock('@/shared/lib/logger', () => ({ logError: (...args: unknown[]) => mockLogError(...args) }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('resend', () => ({ Resend: jest.fn() }))
jest.mock('react-email', () => ({}))
jest.mock('next-intl', () => ({ createTranslator: () => (key: string) => key }))
// The actions themselves are real: only the runs after the response and the PDF are faked
jest.mock('@/domains/invoicing/services/invoiceWorker', () => ({
  ...jest.requireActual('@/domains/invoicing/services/invoiceWorker'),
  processInvoiceJobs: (options: unknown) => mockProcessJobs(options),
}))
jest.mock('@/domains/invoicing/services/invoiceDeliveryService', () => ({
  ...jest.requireActual('@/domains/invoicing/services/invoiceDeliveryService'),
  processInvoiceDeliveries: (options: unknown) => mockProcessDeliveries(options),
  getInvoicePdf: (id: string) => mockGetPdf(id),
}))

const describeDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip

const PERMALINK = 'https://demo.app.invoicexpress.com/documents/PUBLICTOKEN'
const KEY = 'ix-SECRET-KEY-123'
const LEAKS = /PUBLICTOKEN|invoicexpress\.com|SECRET-KEY/

describeDb('invoice dashboard routes', () => {
  let db: typeof import('@/shared/lib/db').db
  let routes: {
    list: typeof import('../route')
    errors: typeof import('../errors/route')
    detail: typeof import('../[id]/route')
    issue: typeof import('../[id]/issue/route')
    resend: typeof import('../[id]/resend/route')
    pdf: typeof import('../[id]/pdf/route')
    open: typeof import('../[id]/open/route')
  }
  let owner: { user: { id: string; role: string } }
  let other: { user: { id: string; role: string } }
  const admin = { user: { id: 'admin-x', role: 'ADMIN' } }
  const propertyIds: string[] = []
  let invoiceId = ''
  let issuable = { id: '', bookingId: '' }
  let resendable = { id: '', bookingId: '' }
  let n = 0

  async function createInvoice(
    permalink: string | null,
    status: InvoiceStatus = 'ISSUED',
    state: { releasedAt?: Date; emailStatus?: 'PENDING' | 'SENT' | 'FAILED'; pdfStatus?: 'FAILED' } = {},
  ) {
    n += 1
    const booking = await db.booking.create({
      data: {
        confirmationCode: `${mockRun}-${n}-X`.toUpperCase(),
        propertyId: propertyIds[0],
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
        status,
        customerName: `${mockRun} client ${n}`,
        customerEmail: 'client@x.test',
        accommodationCents: 27000,
        cleaningFeeCents: 3000,
        totalCents: 30000,
        documentNumber: `R/${n}`,
        // Without a provider document no run of a suite beside this one takes it
        ...state,
        permalink,
        issuedAt: new Date('2026-05-02T10:00:00Z'),
      },
    })
    return { id: invoice.id, bookingId: booking.id }
  }

  beforeAll(async () => {
    ;({ db } = await import('@/shared/lib/db'))
    routes = {
      list: await import('../route'),
      errors: await import('../errors/route'),
      detail: await import('../[id]/route'),
      issue: await import('../[id]/issue/route'),
      resend: await import('../[id]/resend/route'),
      pdf: await import('../[id]/pdf/route'),
      open: await import('../[id]/open/route'),
    }
    for (const name of ['a', 'b']) {
      const user = await db.user.create({ data: { email: `${mockRun}-${name}@a.test`, role: 'OWNER' } })
      if (name === 'a') owner = { user: { id: user.id, role: 'OWNER' } }
      else other = { user: { id: user.id, role: 'OWNER' } }
      const property = await db.property.create({
        data: {
          ownerId: user.id, title: `Casa ${name}`, slug: `${mockRun}-${name}`, description: 'x', address: 'x',
          city: 'Lisboa', pricePerNight: 100,
        },
      })
      propertyIds.push(property.id)
    }
    ;({ id: invoiceId } = await createInvoice(PERMALINK))
    await db.invoiceAttempt.create({
      data: { invoiceId, step: 'FETCH_PDF', outcome: 'RETRYABLE_ERROR', errorCode: 'temporary', message: 'no answer' },
    })
  })

  afterAll(async () => {
    if (!owner || !other) return
    const where = { booking: { propertyId: { in: propertyIds } } }
    await db.invoiceAttempt.deleteMany({ where: { invoice: where } })
    await db.invoice.deleteMany({ where })
    await db.booking.deleteMany({ where: { propertyId: { in: propertyIds } } })
    await db.property.deleteMany({ where: { id: { in: propertyIds } } })
    await db.user.deleteMany({ where: { id: { in: [owner.user.id, other.user.id] } } })
    await db.$disconnect()
  })

  const reset = async () => {
    await db.invoice.update({ where: { id: issuable.id }, data: { status: 'FAILED', releasedAt: null } })
    await db.invoice.update({ where: { id: resendable.id }, data: { emailStatus: 'FAILED' } })
  }

  afterEach(async () => {
    // Nothing is left released for a run of a suite beside this one
    await db.invoice.updateMany({ where: { booking: { propertyId: propertyIds[0] } }, data: { releasedAt: null } })
  })

  beforeEach(async () => {
    jest.resetAllMocks()
    process.env.INVOICEXPRESS_API_KEY = KEY
    mockAuth.mockResolvedValue(owner)
    issuable = await createInvoice(null, 'FAILED')
    resendable = await createInvoice(null, 'ISSUED', { emailStatus: 'FAILED' })
    mockProcessJobs.mockResolvedValue({})
    mockProcessDeliveries.mockResolvedValue({})
    mockGetPdf.mockResolvedValue({ status: 'ready', bytes: new TextEncoder().encode('%PDF-1.7 x'), fileName: 'fatura-R-1.pdf' })
  })

  const request = (path: string, method = 'GET') => new NextRequest(`http://localhost${path}`, { method })
  const at = (id: string) => ({ params: Promise.resolve({ id }) })

  const list = (query = '') => routes.list.GET(request(`/api/dashboard/invoices${query}`))
  const errors = (query = '') => routes.errors.GET(request(`/api/dashboard/invoices/errors${query}`))
  const detail = (id = invoiceId, query = '') => routes.detail.GET(request(`/x${query}`), at(id))
  const issue = (id = issuable.id) => routes.issue.POST(request('/x', 'POST'), at(id))
  const resend = (id = resendable.id) => routes.resend.POST(request('/x', 'POST'), at(id))
  const pdf = (id = invoiceId, query = '') => routes.pdf.GET(request(`/x${query}`), at(id))
  const open = (id = invoiceId) => routes.open.GET(request('/x'), at(id))

  const byId: [string, (id?: string) => Promise<Response>][] = [
    ['detail', detail], ['issue', issue], ['resend', resend], ['pdf', pdf], ['open', open],
  ]
  const every: [string, () => Promise<Response>][] = [['list', () => list()], ['errors', () => errors()], ...byId]

  const stored = (id: string) => db.invoice.findUniqueOrThrow({ where: { id } })

  const untouched = async () => {
    expect(await stored(issuable.id)).toMatchObject({ status: 'FAILED', releasedAt: null })
    expect(await stored(resendable.id)).toMatchObject({ emailStatus: 'FAILED' })
    expect(mockGetPdf).not.toHaveBeenCalled()
    expect(mockAfter).not.toHaveBeenCalled()
  }

  it.each(every)('%s: 401 without a session and 403 for a guest', async (_name, call) => {
    mockAuth.mockResolvedValue(null)
    expect((await call()).status).toBe(401)
    mockAuth.mockResolvedValue({ user: { id: owner.user.id, role: 'GUEST' } })
    const res = await call()
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ data: null, error: 'Forbidden.' })
    await untouched()
  })

  it.each(byId)('%s: a foreign and a missing invoice give the same 404', async (_name, call) => {
    mockAuth.mockResolvedValue(other)
    const foreign = await call()
    mockAuth.mockResolvedValue(owner)
    const missing = await call('missing')
    const invalidId = await call('../etc')
    const bodies = await Promise.all([foreign, missing, invalidId].map((res) => res.json()))
    expect([foreign.status, missing.status, invalidId.status]).toEqual([404, 404, 404])
    expect(bodies[0]).toEqual({ data: null, error: 'Invoice not found.' })
    expect(bodies[1]).toEqual(bodies[0])
    expect(bodies[2]).toEqual(bodies[0])
    await untouched()
  })

  it.each(every)('%s: the owner and an ADMIN succeed, and nothing secret is in the body', async (_name, call) => {
    for (const session of [owner, admin]) {
      mockAuth.mockResolvedValue(session)
      await reset()
      const res = await call()
      expect([200, 202, 302]).toContain(res.status)
      expect(await res.text()).not.toMatch(LEAKS)
    }
  })

  it('list and errors show another owner nothing', async () => {
    mockAuth.mockResolvedValue(other)
    expect((await (await list()).json()).data).toMatchObject({ invoices: [], total: 0, series: [] })
    expect((await (await errors()).json()).data).toMatchObject({ errors: [], total: 0 })
  })

  it('list filters and paginates, capping the page size at 100', async () => {
    const res = await list(`?status=ISSUED&booking=${mockRun}-1-x&customer=&pageSize=500&page=1`)
    expect(res.status).toBe(200)
    expect((await res.json()).data).toMatchObject({ total: 1, page: 1, pageSize: 100, invoices: [{ id: invoiceId }] })
    expect((await (await list(`?status=FAILED&booking=${mockRun}-1-x`)).json()).data).toMatchObject({ total: 0, pageSize: 20 })
    expect((await (await list('?page=abc&pageSize=-1')).json()).data).toMatchObject({ page: 1, pageSize: 20 })
  })

  it.each(['?status=NOPE', '?from=2026-13-01', '?to=yesterday', '?from=2026-05-02&to=2026-05-01'])(
    'list rejects %s',
    async (query) => {
      const res = await list(query)
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ data: null, error: expect.any(String), details: expect.any(Object) })
    },
  )

  it('detail and errors paginate the attempts', async () => {
    const res = await (await detail(invoiceId, '?pageSize=1000')).json()
    expect(res.data.attempts).toMatchObject({ total: 1, pageSize: 100, items: [{ message: 'no answer' }] })
    expect((await (await errors('?page=2')).json()).data).toMatchObject({ total: 1, page: 2, errors: [] })
  })

  /** The deadline leaves time for the longest jobs and ends before the function does. */
  const expectDeadline = (deadline: number, longestMs: number, maxDuration: number) => {
    expect(deadline - Date.now()).toBeGreaterThan(longestMs)
    expect(deadline - Date.now()).toBeLessThanOrEqual((maxDuration - 10) * 1000)
  }

  it('issue answers 202 before the job runs, and runs it after the response', async () => {
    const res = await issue()
    expect(res.status).toBe(202)
    expect(await res.json()).toEqual({ data: { queued: true }, error: null })
    expect(await stored(issuable.id)).toMatchObject({ status: 'PENDING', releasedAt: expect.any(Date), attempts: 0 })
    expect(mockProcessJobs).not.toHaveBeenCalled()

    await mockAfter.mock.calls[0][0]()
    const [options] = mockProcessJobs.mock.calls[0]
    expect(options).toEqual({ bookingIds: [issuable.bookingId], deadline: expect.any(Number) })
    expect(mockProcessDeliveries).toHaveBeenCalledWith(options)
    // 60 s of issuing, then 55 s of delivery
    expectDeadline(options.deadline, 115_000, routes.issue.maxDuration)
  })

  it('resend answers 202 and sends after the response, without issuing', async () => {
    const res = await resend()
    expect(res.status).toBe(202)
    expect(await stored(resendable.id)).toMatchObject({ emailStatus: 'PENDING', pdfStatus: 'PENDING' })
    expect(mockProcessDeliveries).not.toHaveBeenCalled()

    await mockAfter.mock.calls[0][0]()
    const [options] = mockProcessDeliveries.mock.calls[0]
    expect(options).toEqual({ bookingIds: [resendable.bookingId], deadline: expect.any(Number) })
    expect(mockProcessJobs).not.toHaveBeenCalled()
    expectDeadline(options.deadline, 55_000, routes.resend.maxDuration)
  })

  it('a failure after the response is only logged, leaving the job to the cron', async () => {
    mockProcessJobs.mockRejectedValue(new Error('boom'))
    await issue()
    await expect(mockAfter.mock.calls[0][0]()).resolves.toBeUndefined()
    expect(mockLogError).toHaveBeenCalled()
    expect(mockProcessDeliveries).toHaveBeenCalled()
  })

  it.each<[string, InvoiceStatus, Parameters<typeof createInvoice>[2]]>([
    ['retrying', 'RETRYING', {}],
    ['waiting for the host', 'PENDING', {}],
  ])('issue accepts an invoice %s', async (_name, status, state) => {
    const { id } = await createInvoice(null, status, state)
    expect((await issue(id)).status).toBe(202)
    expect(await stored(id)).toMatchObject({ status, releasedAt: status === 'PENDING' ? expect.any(Date) : null })
  })

  it.each<[string, 'issue' | 'resend', InvoiceStatus, Parameters<typeof createInvoice>[2]]>([
    ['an issued invoice', 'issue', 'ISSUED', {}],
    ['a queued invoice', 'issue', 'PENDING', { releasedAt: new Date('2099-01-01') }],
    ['a job in progress', 'issue', 'PROCESSING', {}],
    ['an email already sent', 'resend', 'ISSUED', { emailStatus: 'SENT', pdfStatus: 'FAILED' }],
    ['a delivery still pending', 'resend', 'ISSUED', {}],
    ['an invoice needing a credit note', 'resend', 'CREDIT_NOTE_REQUIRED', { emailStatus: 'FAILED' }],
  ])('409 for %s on %s', async (_name, action, status, state) => {
    const { id } = await createInvoice(null, status, state)
    const before = await stored(id)
    const res = await (action === 'issue' ? issue : resend)(id)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({
      data: null, error: expect.any(String), code: action === 'issue' ? 'NOT_ISSUABLE' : 'NOT_RESENDABLE',
    })
    expect(await stored(id)).toEqual(before)
    expect(mockAfter).not.toHaveBeenCalled()
  })

  it.each([
    ['issue a failed invoice', () => issue(), [202, 409]],
    ['resend', () => resend(), [202, 409]],
  ])('two simultaneous clicks to %s queue it once', async (_name, click, expected) => {
    const statuses = (await Promise.all([click(), click()])).map((res) => res.status)
    expect(statuses.sort()).toEqual(expected)
    expect(mockAfter).toHaveBeenCalledTimes(1)
  })

  it('two simultaneous clicks release a waiting invoice once', async () => {
    const { id } = await createInvoice(null, 'PENDING')
    expect((await Promise.all([issue(id), issue(id)])).map((res) => res.status).sort()).toEqual([202, 409])
    expect(mockAfter).toHaveBeenCalledTimes(1)
  })

  it('409 for retrying a cancelled booking, queuing nothing', async () => {
    const { id, bookingId } = await createInvoice(null, 'PENDING')
    const { syncInvoiceWithBooking } = await import('@/domains/invoicing/services/invoiceCancellationService')
    await db.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: bookingId }, data: { status: 'CANCELLED' } })
      await syncInvoiceWithBooking(tx, bookingId)
    })
    const res = await issue(id)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('NOT_ISSUABLE')
    expect(await stored(id)).toMatchObject({ status: 'FAILED', lastErrorCode: 'BOOKING_CANCELLED' })
    expect(mockAfter).not.toHaveBeenCalled()
  })

  it.each([
    '?page=99999999999999999999',
    '?page=9007199254740991&pageSize=100',
  ])('list, errors and detail answer %s with the first page', async (query) => {
    for (const res of [await list(query), await errors(query), await detail(invoiceId, query)]) {
      expect(res.status).toBe(200)
      const { data } = await res.json()
      expect(data.attempts?.page ?? data.page).toBe(1)
    }
  })

  it.each([
    '?from=0000-01-01', '?to=0000-01-01', '?to=9999-12-31', '?customer=a%00b', '?booking=%00', '?series=%00',
  ])('list answers 400 to %s', async (query) => {
    expect((await list(query)).status).toBe(400)
  })

  it('pdf streams inline, or as an attachment on request, without shared caching', async () => {
    const res = await pdf()
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toBe('inline; filename="fatura-R-1.pdf"')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('%PDF-1.7 x')
    expect((await pdf(invoiceId, '?download=1')).headers.get('content-disposition')).toBe(
      'attachment; filename="fatura-R-1.pdf"',
    )
  })

  it('pdf rejects an unknown download value', async () => {
    expect((await pdf(invoiceId, '?download=yes')).status).toBe(400)
    expect(mockGetPdf).not.toHaveBeenCalled()
  })

  it.each([
    ['generating', 202, 'PDF_GENERATING'],
    ['unavailable', 409, 'PDF_UNAVAILABLE'],
  ])('pdf answers %s with %i', async (status, http, code) => {
    mockGetPdf.mockResolvedValue({ status })
    const res = await pdf()
    expect(res.status).toBe(http)
    expect(await res.json()).toMatchObject({ data: null, error: expect.any(String), code })
  })

  it.each([
    ['the provider', new InvoiceXpressError('temporary', 'download failed'), 502, 'PDF_PROVIDER_ERROR'],
    ['anything else', new Error(`https://files.invoicexpress.com/x?api_key=${KEY}`), 500, undefined],
  ])('pdf hides a failure of %s', async (_name, error, http, code) => {
    mockGetPdf.mockRejectedValue(error)
    const res = await pdf()
    const body = await res.json()
    expect(res.status).toBe(http)
    expect(body.code).toBe(code)
    expect(JSON.stringify(body)).not.toMatch(LEAKS)
  })

  it('open redirects to the stored permalink, without keeping or passing it on', async () => {
    const res = await open()
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(PERMALINK)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(mockLogError).not.toHaveBeenCalled()
  })

  it.each([
    ['no permalink', null],
    ['http', 'http://demo.app.invoicexpress.com/documents/PUBLICTOKEN'],
    ['another host', 'https://evil.test/documents/PUBLICTOKEN'],
    ['a lookalike host', 'https://evilinvoicexpress.com/PUBLICTOKEN'],
    ['the domain as a subdomain', 'https://invoicexpress.com.evil.test/PUBLICTOKEN'],
    ['the domain as user info', 'https://invoicexpress.com@evil.test/PUBLICTOKEN'],
    ['user info on our host', 'https://u:p@demo.app.invoicexpress.com/PUBLICTOKEN'],
    ['another port', 'https://demo.app.invoicexpress.com:8443/PUBLICTOKEN'],
    ['a script URL', 'javascript:alert(1)'],
    ['not a URL', 'PUBLICTOKEN'],
  ])('open refuses %s', async (_name, permalink) => {
    const { id } = await createInvoice(permalink)
    const res = await open(id)
    expect(res.status).toBe(409)
    expect(res.headers.get('location')).toBeNull()
    const body = await res.json()
    expect(body).toMatchObject({ data: null, code: 'DOCUMENT_LINK_UNAVAILABLE' })
    expect(JSON.stringify(body)).not.toMatch(LEAKS)
  })
})
