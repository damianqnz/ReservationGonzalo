/**
 * @jest-environment node
 *
 * PDF fetch and guest email against a real Postgres, with InvoiceXpress faked at `fetch` and Resend
 * at its client. Runs only against the throwaway database on localhost:55432; skipped elsewhere.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import type { InvoiceStatus } from '@/generated/prisma/client'

const mockRun = `dlv${Date.now().toString(36)}`
const mockSend = jest.fn()

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send: mockSend } })) }))
jest.mock('react-email', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react')
  const Pass = ({ children }: { children?: React.ReactNode }) => createElement('div', null, children)
  return { Html: Pass, Head: Pass, Body: Pass, Container: Pass, Section: Pass, Text: Pass, Hr: Pass, Heading: Pass, Button: Pass }
})
jest.mock('next-intl', () => ({ createTranslator: () => (key: string) => key }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const PDF_URL = 'https://files.example.test/signed/doc.pdf?token=SIGNEDTOKEN'
const PDF = '%PDF-1.7 invoice'
const ix = {
  requests: [] as string[],
  /** Taken one per PDF link request: `generating` or an HTTP status. */
  answers: [] as ('generating' | number)[],
  onDownload: undefined as (() => Promise<unknown>) | undefined,
  pdf: PDF,
}

async function fakeFetch(input: string | URL): Promise<Response> {
  const url = new URL(String(input))
  if (url.hostname === 'files.example.test') {
    ix.requests.push('download')
    await ix.onDownload?.()
    return new Response(ix.pdf)
  }
  ix.requests.push(url.pathname)
  const answer = ix.answers.shift()
  if (answer === 'generating') return new Response('', { status: 202 })
  if (answer) return new Response(JSON.stringify({ errors: [{ error: `no ${PDF_URL}` }] }), { status: answer })
  return new Response(JSON.stringify({ pdf: { url: PDF_URL } }))
}

type Payload = { to: string; subject: string; react: React.ReactElement; attachments: { filename: string; content: Buffer }[] }
/** Resend as documented: a repeated key sends nothing again, and refuses a changed payload. */
const mailbox = new Map<string, Payload>()
async function resend(payload: Payload, options: { idempotencyKey: string }) {
  const earlier = mailbox.get(options.idempotencyKey)
  if (!earlier) mailbox.set(options.idempotencyKey, payload)
  else if (!earlier.attachments[0].content.equals(payload.attachments[0].content)) {
    return { error: { name: 'invalid_idempotent_request', statusCode: 409, message: 'changed' } }
  }
  return { error: null }
}
const refused = (statusCode: number, name = 'validation_error') => async () => ({
  error: { name, statusCode, message: 'refused' },
})

const describeDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '') ? describe : describe.skip

describeDb('invoice delivery on a real database', () => {
  let db: typeof import('@/shared/lib/db').db
  let delivery: typeof import('../invoiceDeliveryService')
  let worker: typeof import('../invoiceWorker')
  let logError: jest.Mock
  let ownerId = ''
  let propertyId = ''
  let n = 0
  const realFetch = global.fetch

  beforeAll(async () => {
    process.env.INVOICEXPRESS_API_KEY = 'ix-test-key'
    process.env.RESEND_API_KEY = 're_test_key'
    process.env.RESEND_FROM_EMAIL = 'from@x.test'
    global.fetch = fakeFetch as typeof fetch
    ;({ db } = await import('@/shared/lib/db'))
    ;({ logError } = (await import('@/shared/lib/logger')) as unknown as { logError: jest.Mock })
    delivery = await import('../invoiceDeliveryService')
    worker = await import('../invoiceWorker')
    ownerId = (await db.user.create({ data: { email: `${mockRun}@a.test`, role: 'OWNER' } })).id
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
    await db.booking.deleteMany({ where: { propertyId } })
    await db.notification.deleteMany({ where: { userId: ownerId } })
    await db.property.deleteMany({ where: { id: propertyId } })
    await db.user.deleteMany({ where: { id: ownerId } })
    await db.$disconnect()
  })

  beforeEach(() => {
    Object.assign(ix, { requests: [], answers: [], onDownload: undefined, pdf: PDF })
    mailbox.clear()
    mockSend.mockReset().mockImplementation(resend)
    logError?.mockClear()
    jest.restoreAllMocks()
  })

  const T0 = new Date(Math.ceil(Date.now() / 86_400_000) * 86_400_000 + 12 * 60 * 60 * 1000)
  const later = (ms: number) => new Date(T0.getTime() + ms)
  const MINUTE = 60_000
  const HOUR = 60 * MINUTE

  async function issued(data: { status?: InvoiceStatus } = {}) {
    n += 1
    const booking = await db.booking.create({
      data: {
        propertyId,
        confirmationCode: `${mockRun}-${n}`,
        guestName: 'Ana Sousa',
        guestEmail: `ana@${mockRun}.test`,
        guestCount: 2,
        checkIn: new Date('2030-03-01T00:00:00Z'),
        checkOut: new Date('2030-03-05T00:00:00Z'),
        nights: 4,
        pricePerNight: 100,
        totalPrice: 400,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
      },
    })
    await db.invoice.create({
      data: {
        bookingId: booking.id,
        idempotencyKey: `invoice:${booking.id}`,
        status: 'ISSUED',
        releasedAt: T0,
        nextAttemptAt: T0,
        attempts: 1,
        customerName: 'Ana Sousa',
        customerEmail: `ana@${mockRun}.test`,
        accommodationCents: 40000,
        cleaningFeeCents: 0,
        totalCents: 40000,
        vatRate: 6,
        providerDocumentId: String(1000 + n),
        documentNumber: `${n}/T`,
        atcud: `ATCUD-${n}`,
        permalink: 'https://example.test/permalink/PERMA',
        issuedAt: T0,
        ...data,
      },
    })
    return booking.id
  }
  const run = (bookingId: string, now = T0, extra: Record<string, unknown> = {}) =>
    delivery.processInvoiceDeliveries({ bookingIds: [bookingId], now, ...extra })
  const stored = (bookingId: string) =>
    db.invoice.findUniqueOrThrow({ where: { bookingId }, include: { attemptLog: { orderBy: { createdAt: 'asc' } } } })
  /** Everything about the invoice that delivery may never change. */
  async function fiscal(bookingId: string) {
    const delivery = new Set([
      'pdfStatus', 'pdfAttempts', 'emailStatus', 'emailAttempts', 'emailSentAt',
      'nextAttemptAt', 'lockedAt', 'updatedAt', 'attemptLog',
    ])
    return Object.fromEntries(Object.entries(await stored(bookingId)).filter(([key]) => !delivery.has(key)))
  }
  const notices = (bookingId: string) =>
    db.notification.count({ where: { userId: ownerId, type: 'SYSTEM', data: { path: ['bookingId'], equals: bookingId } } })
  const none = { sent: 0, waiting: 0, retrying: 0, failed: 0 }
  const log = async (bookingId: string) =>
    (await stored(bookingId)).attemptLog.map(({ step, outcome, errorCode }) => [step, outcome, errorCode])

  it('waits while the PDF is generated, without counting an error, then sends it', async () => {
    const id = await issued()
    const before = await fiscal(id)
    ix.answers = ['generating']
    expect(await run(id)).toEqual({ ...none, waiting: 1 })
    expect(await stored(id)).toMatchObject({
      pdfStatus: 'PENDING', pdfAttempts: 0, emailStatus: 'PENDING', emailAttempts: 0, lockedAt: null,
      nextAttemptAt: later(MINUTE),
    })
    expect(await log(id)).toEqual([['FETCH_PDF', 'RETRYABLE_ERROR', 'PDF_GENERATING']])
    expect(await run(id, later(1000))).toEqual(none)
    expect(mockSend).not.toHaveBeenCalled()

    expect(await run(id, later(MINUTE))).toEqual({ ...none, sent: 1 })
    expect(await stored(id)).toMatchObject({ pdfStatus: 'READY', emailStatus: 'SENT', emailSentAt: later(MINUTE), lockedAt: null })
    expect((await log(id)).slice(1)).toEqual([['FETCH_PDF', 'SUCCESS', null], ['SEND_EMAIL', 'SUCCESS', null]])
    expect(await fiscal(id)).toEqual(before)
    expect(await run(id, later(48 * HOUR))).toEqual(none)
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it('sends the PDF bytes under a name built from the invoice number', async () => {
    const id = await issued()
    await run(id)
    const [payload, options] = mockSend.mock.calls[0]
    expect(payload.to).toBe(`ana@${mockRun}.test`)
    expect(payload.attachments).toEqual([
      { filename: `fatura-${n}-T.pdf`, content: Buffer.from(PDF), contentType: 'application/pdf' },
    ])
    expect(options.idempotencyKey).toBe(`invoice-email/${(await stored(id)).id}`)
  })

  it('keeps the invoice ISSUED when the PDF fails, and backs off', async () => {
    const id = await issued()
    const before = await fiscal(id)
    ix.answers = [500]
    expect(await run(id)).toEqual({ ...none, retrying: 1 })
    expect(await stored(id)).toMatchObject({
      status: 'ISSUED', pdfStatus: 'PENDING', pdfAttempts: 1, emailAttempts: 0, lockedAt: null, nextAttemptAt: later(5 * MINUTE),
    })
    expect((await stored(id)).attemptLog).toEqual([
      expect.objectContaining({ step: 'FETCH_PDF', outcome: 'RETRYABLE_ERROR', errorCode: 'temporary', httpStatus: 500 }),
    ])
    expect(mockSend).not.toHaveBeenCalled()
    expect(await run(id, later(4 * MINUTE))).toEqual(none)
    expect(await run(id, later(5 * MINUTE))).toEqual({ ...none, sent: 1 })
    expect(await fiscal(id)).toEqual(before)
  })

  it('keeps the invoice ISSUED when the email fails, and retries only the delivery', async () => {
    const id = await issued()
    const before = await fiscal(id)
    mockSend.mockImplementationOnce(refused(422))
    expect(await run(id)).toEqual({ ...none, retrying: 1 })
    expect(await stored(id)).toMatchObject({
      status: 'ISSUED', pdfStatus: 'READY', emailStatus: 'PENDING', emailAttempts: 1, emailSentAt: null,
      lockedAt: null, nextAttemptAt: later(5 * MINUTE),
    })
    expect(await log(id)).toEqual([['FETCH_PDF', 'SUCCESS', null], ['SEND_EMAIL', 'RETRYABLE_ERROR', 'REJECTED']])

    expect(await run(id, later(5 * MINUTE))).toEqual({ ...none, sent: 1 })
    expect(await fiscal(id)).toEqual(before)
    // The PDF is not stored, so it is read again; nothing fiscal is asked of the provider
    expect(ix.requests.filter((r) => r !== 'download' && !r.endsWith('/pdf'))).toEqual([])
  })

  it('two concurrent runs send one email', async () => {
    const id = await issued()
    const counts = await Promise.all([run(id), run(id)])
    expect(counts.reduce((sum, c) => sum + c.sent, 0)).toBe(1)
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it('a run started while another is sending does nothing', async () => {
    const id = await issued()
    mockSend.mockImplementation(async (payload, options) => {
      expect(await run(id, later(MINUTE))).toEqual(none)
      return resend(payload, options)
    })
    expect(await run(id)).toEqual({ ...none, sent: 1 })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  /** Resend accepts the email and the database is lost before it can be recorded. */
  async function crashAfterSending() {
    const id = await issued()
    mockSend.mockImplementationOnce(async (payload, options) => {
      const accepted = await resend(payload, options)
      jest.spyOn(db, '$transaction').mockRejectedValueOnce(new Error('connection lost'))
      return accepted
    })
    expect(await run(id)).toEqual({ ...none, retrying: 1 })
    expect(await stored(id)).toMatchObject({ emailStatus: 'PENDING', emailAttempts: 1, lockedAt: T0 })
    expect(await log(id)).toContainEqual(['SEND_EMAIL', 'RETRYABLE_ERROR', 'SEND_UNCONFIRMED'])
    return id
  }

  it.each([
    ['the same PDF', PDF],
    ['a regenerated PDF', `${PDF} again`],
  ])('after a crash between sending and saving, retries with the same key (%s) and sends once', async (_label, pdf) => {
    const id = await crashAfterSending()
    expect(await run(id, later(MINUTE))).toEqual(none)
    ix.pdf = pdf
    expect(await run(id, later(6 * MINUTE))).toEqual({ ...none, sent: 1 })
    expect(mailbox.size).toBe(1)
    expect(mockSend.mock.calls[1][1]).toEqual(mockSend.mock.calls[0][1])
    expect(await stored(id)).toMatchObject({ emailStatus: 'SENT', lockedAt: null })
  })

  it('does not send again once Resend may have forgotten the key, and says so once', async () => {
    const id = await crashAfterSending()
    const before = await fiscal(id)
    mailbox.clear()
    expect(await run(id, later(25 * HOUR))).toEqual({ ...none, failed: 1 })
    expect(mockSend).toHaveBeenCalledTimes(1)
    expect(await stored(id)).toMatchObject({ emailStatus: 'FAILED', lockedAt: null })
    expect(await log(id)).toContainEqual(['SEND_EMAIL', 'PERMANENT_ERROR', 'SEND_UNCONFIRMED_EXPIRED'])
    expect(await notices(id)).toBe(1)
    expect(await run(id, later(26 * HOUR))).toEqual(none)
    expect(await notices(id)).toBe(1)
    expect(await fiscal(id)).toEqual(before)
  })

  it('applies the same limit to a send that got no answer', async () => {
    const id = await issued()
    mockSend.mockImplementationOnce(async () => {
      throw new Error('socket hang up')
    })
    await run(id)
    expect(await run(id, later(23 * HOUR))).toEqual({ ...none, failed: 1 })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  it('retries a refused send however late, since nothing was sent', async () => {
    const id = await issued()
    mockSend.mockImplementationOnce(refused(429, 'rate_limit_exceeded'))
    await run(id)
    expect(await run(id, later(30 * HOUR))).toEqual({ ...none, sent: 1 })
  })

  it.each([
    ['PDF', 'pdfStatus', 'pdfAttempts', 'FETCH_PDF', () => (ix.answers = Array(20).fill(500))],
    ['email', 'emailStatus', 'emailAttempts', 'SEND_EMAIL', () => mockSend.mockImplementation(refused(422))],
  ] as const)('gives up on the %s after the cap, notifying once', async (_label, status, counter, step, break_) => {
    const id = await issued()
    const before = await fiscal(id)
    break_()
    // The backoff never outlives the time Resend keeps a key
    let now = T0
    for (let attempt = 1; attempt < worker.MAX_ATTEMPTS; attempt++) {
      expect(await run(id, now)).toEqual({ ...none, retrying: 1 })
      now = (await stored(id)).nextAttemptAt
    }
    expect(now.getTime() - T0.getTime()).toBeLessThan(23 * HOUR)
    expect(await notices(id)).toBe(0)
    expect(await run(id, now)).toEqual({ ...none, failed: 1 })
    expect(await run(id, later(100 * HOUR))).toEqual(none)

    const invoice = await stored(id)
    expect(invoice).toMatchObject({ status: 'ISSUED', lockedAt: null, [status]: 'FAILED', [counter]: worker.MAX_ATTEMPTS })
    expect(invoice.attemptLog.filter((a) => a.step === step).map((a) => a.outcome)).toEqual([
      ...Array(worker.MAX_ATTEMPTS - 1).fill('RETRYABLE_ERROR'),
      'PERMANENT_ERROR',
    ])
    expect(await notices(id)).toBe(1)
    expect(await fiscal(id)).toEqual(before)
  })

  it('puts no URL, token or key in logs, attempts, notifications or the email', async () => {
    const id = await issued()
    ix.answers = [500]
    await run(id)
    mockSend.mockImplementationOnce(async () => {
      throw new Error('socket hang up')
    })
    await run(id, later(HOUR))
    expect(await run(id, later(2 * HOUR))).toEqual({ ...none, sent: 1 })
    const [payload] = mockSend.mock.calls[1]
    const written = JSON.stringify([
      (await stored(id)).attemptLog,
      await db.notification.findMany({ where: { userId: ownerId } }),
      logError.mock.calls.map(([scope, error, context]) => [scope, String(error?.message ?? error), context]),
      payload.subject,
      renderToStaticMarkup(payload.react),
    ])
    expect(written).not.toMatch(/https?:|SIGNEDTOKEN|PERMA|ix-test-key|re_test_key/)
  })

  it.each(['PENDING', 'PROCESSING', 'DRAFT_CREATED', 'RETRYING', 'FAILED', 'CREDIT_NOTE_REQUIRED'] as const)(
    'never emails a %s invoice',
    async (status) => {
      const id = await issued({ status })
      expect(await run(id)).toEqual(none)
      expect(mockSend).not.toHaveBeenCalled()
      expect(ix.requests).toEqual([])
    },
  )

  it('does not send when the invoice stops being ISSUED while its PDF is read', async () => {
    const id = await issued()
    ix.onDownload = () => db.invoice.update({ where: { bookingId: id }, data: { status: 'CREDIT_NOTE_REQUIRED' } })
    expect(await run(id)).toEqual(none)
    expect(mockSend).not.toHaveBeenCalled()
    expect((await stored(id)).emailAttempts).toBe(0)
  })

  it.each([
    ['cancelled', { status: 'CANCELLED' }],
    ['refunded', { paymentStatus: 'REFUNDED' }],
  ])('does not email the invoice of a booking %s before the email left', async (_label, change) => {
    const { updateReservation } = await import('@/domains/booking/services/reservationService')
    const id = await issued()
    mockSend.mockImplementationOnce(refused(422))
    await run(id)
    await updateReservation(id, change)
    expect(await run(id, later(HOUR))).toEqual(none)
    expect(mockSend).toHaveBeenCalledTimes(1)
    expect(await stored(id)).toMatchObject({ status: 'CREDIT_NOTE_REQUIRED', emailStatus: 'PENDING', emailSentAt: null })
  })

  it('a delivery under way is invisible to the issuing worker', async () => {
    const id = await issued()
    ix.onDownload = async () => {
      expect(await worker.processInvoiceJobs({ bookingIds: [id], clock: () => later(HOUR) })).toEqual({
        issued: 0, retrying: 0, failed: 0,
      })
    }
    expect(await run(id)).toEqual({ ...none, sent: 1 })
    expect((await stored(id)).attempts).toBe(1)
  })

  it('gives up on a PDF still generating after 24 hours, notifying once', async () => {
    const id = await issued()
    const before = await fiscal(id)
    ix.answers = Array(10).fill('generating')
    expect(await run(id)).toEqual({ ...none, waiting: 1 })
    expect(await run(id, later(12 * HOUR))).toEqual({ ...none, waiting: 1 })
    expect(await notices(id)).toBe(0)
    expect(await run(id, later(24 * HOUR))).toEqual({ ...none, failed: 1 })
    expect(await stored(id)).toMatchObject({ status: 'ISSUED', pdfStatus: 'FAILED', emailStatus: 'PENDING', lockedAt: null })
    // One row for the wait, one for giving up
    expect(await log(id)).toEqual([
      ['FETCH_PDF', 'RETRYABLE_ERROR', 'PDF_GENERATING'],
      ['FETCH_PDF', 'PERMANENT_ERROR', 'PDF_TIMEOUT'],
    ])
    expect(await run(id, later(48 * HOUR))).toEqual(none)
    expect(await notices(id)).toBe(1)
    expect(mockSend).not.toHaveBeenCalled()
    expect(await fiscal(id)).toEqual(before)
  })

  it('a refusal for a changed PDF after an unanswered send means it was accepted', async () => {
    const id = await issued()
    mockSend.mockImplementationOnce(async (payload: Payload, options: { idempotencyKey: string }) => {
      await resend(payload, options)
      throw new Error('socket hang up')
    })
    expect(await run(id)).toEqual({ ...none, retrying: 1 })
    ix.pdf = '%PDF-1.7 rendered again'
    expect(await run(id, later(HOUR))).toEqual({ ...none, sent: 1 })
    expect(await stored(id)).toMatchObject({ emailStatus: 'SENT' })
    expect(mailbox.size).toBe(1)
  })

  it('takes a bounded batch and starts no send that could outlive the deadline', async () => {
    const ids = [await issued(), await issued(), await issued()]
    const all = (extra: Record<string, unknown>) => delivery.processInvoiceDeliveries({ bookingIds: ids, now: T0, ...extra })
    // PDF link, download and send, each at its timeout
    const longest = 15_000 + 30_000 + 10_000
    expect(await all({ deadline: Date.now() + longest - 1000 })).toEqual({ ...none, deferred: 3 })
    expect(ix.requests).toEqual([])
    expect(await all({ deadline: Date.now() + longest + 1000, limit: 1 })).toEqual({ ...none, sent: 1 })
    expect(await all({ limit: 2 })).toEqual({ ...none, sent: 2 })
  })

  const BLOCKED =
    'Envio de faturas bloqueado | As faturas não estão a ser enviadas por email devido à configuração do envio. Verifique na Resend o domínio do remetente e as variáveis RESEND_API_KEY e RESEND_FROM_EMAIL. O envio é repetido automaticamente.'
  const messages = async (bookingId: string) =>
    (
      await db.notification.findMany({
        where: { userId: ownerId, data: { path: ['bookingId'], equals: bookingId } },
        select: { title: true, message: true },
      })
    ).map((n) => `${n.title} | ${n.message}`)
  const set = (bookingId: string, data: Record<string, unknown>) => db.invoice.update({ where: { bookingId }, data })

  it.each([
    ['an unverified sender', refused(403)],
    ['a missing key', refused(401, 'missing_api_key')],
  ])('%s spends no attempt, never fails and is told once', async (_label, fault) => {
    const id = await issued()
    mockSend.mockImplementation(fault)
    let now = T0
    for (let i = 0; i < worker.MAX_ATTEMPTS + 2; i++) {
      expect(await run(id, now)).toEqual({ ...none, retrying: 1 })
      now = (await stored(id)).nextAttemptAt
    }
    expect(await stored(id)).toMatchObject({ emailStatus: 'PENDING', emailAttempts: 0, lockedAt: null })
    expect(await messages(id)).toEqual([BLOCKED])
    mockSend.mockImplementation(resend)
    expect(await run(id, now)).toEqual({ ...none, sent: 1 })
  })

  /** Runs `work` while the database refuses any notice about the booking. */
  async function refusingNotices(bookingId: string, work: () => Promise<void>) {
    await db.$executeRawUnsafe(
      `CREATE FUNCTION t3_no_mail_notice() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no notice'; END $$`,
    )
    await db.$executeRawUnsafe(
      `CREATE TRIGGER t3_no_mail_notice BEFORE INSERT ON notifications FOR EACH ROW
       WHEN (NEW.data->>'bookingId' = '${bookingId}') EXECUTE FUNCTION t3_no_mail_notice()`,
    )
    try {
      await work()
    } finally {
      await db.$executeRawUnsafe('DROP TRIGGER t3_no_mail_notice ON notifications')
      await db.$executeRawUnsafe('DROP FUNCTION t3_no_mail_notice')
    }
  }
  const generatingSince = (invoiceId: string) =>
    db.invoiceAttempt.create({
      data: {
        invoiceId, step: 'FETCH_PDF', outcome: 'RETRYABLE_ERROR', errorCode: 'PDF_GENERATING',
        createdAt: later(-48 * HOUR),
      },
    })

  it.each([
    ['send cap', async (id: string) => {
      await set(id, { emailAttempts: worker.MAX_ATTEMPTS - 1 })
      mockSend.mockImplementation(refused(422))
    }],
    ['exhausted send', async (id: string) => void (await set(id, { emailAttempts: worker.MAX_ATTEMPTS }))],
    ['PDF cap', async (id: string) => {
      await set(id, { pdfAttempts: worker.MAX_ATTEMPTS - 1 })
      ix.answers = [500]
    }],
    ['PDF wait', async (id: string) => {
      await generatingSince((await stored(id)).id)
      ix.answers = ['generating']
    }],
    ['configuration fault', async () => void mockSend.mockImplementation(refused(403))],
  ])('the outcome of a %s is not saved without its notice', async (_label, arrange) => {
    const id = await issued()
    await arrange(id)
    const answers = [...ix.answers]
    await refusingNotices(id, async () => {
      await run(id)
      expect(await stored(id)).toMatchObject({ pdfStatus: expect.not.stringMatching('FAILED'), emailStatus: 'PENDING' })
    })
    ix.answers = answers
    await run(id, later(worker.LOCK_MS + HOUR))
    expect(await messages(id)).toHaveLength(1)
  })

  it('counts a PDF attempt before the step, so a worker that dies there reaches the cap', async () => {
    const id = await issued()
    let during = 0
    ix.onDownload = async () => {
      during = (await stored(id)).pdfAttempts
    }
    await run(id)
    expect(during).toBe(1)
    expect((await stored(id)).pdfAttempts).toBe(0)

    // Every attempt was started and none came back
    const dead = await issued()
    await set(dead, { pdfAttempts: worker.MAX_ATTEMPTS })
    ix.requests = []
    expect(await run(dead)).toEqual({ ...none, failed: 1 })
    expect(ix.requests).toEqual([])
    expect(await stored(dead)).toMatchObject({ pdfStatus: 'FAILED' })
    expect(await notices(dead)).toBe(1)
  })

  it('sends the same payload and key when the booking changed between retries', async () => {
    const id = await issued()
    await set(id, { customerName: 'Sousa Lda' })
    mockSend.mockImplementationOnce(async (payload: Payload, options: { idempotencyKey: string }) => {
      await resend(payload, options)
      throw new Error('socket hang up')
    })
    await run(id)
    await db.booking.update({ where: { id }, data: { guestName: 'Someone else' } })
    await run(id, later(HOUR))
    const [[first, one], [second, two]] = mockSend.mock.calls as [Payload, { idempotencyKey: string }][]
    expect(two).toEqual(one)
    expect(second.subject).toBe(first.subject)
    expect(renderToStaticMarkup(second.react)).toBe(renderToStaticMarkup(first.react))
    expect(second.react.props).toMatchObject({ data: { guestName: 'Sousa Lda' } })
  })

  describe('manual delivery', () => {
    const ago = (ms: number) => new Date(Date.now() - ms)
    const again = async (bookingId: string) => delivery.requestInvoiceDelivery((await stored(bookingId)).id)

    it('waits for a PDF again after the wait was given up', async () => {
      const id = await issued()
      await set(id, { nextAttemptAt: ago(72 * HOUR) })
      ix.answers = ['generating', 'generating']
      await run(id, ago(72 * HOUR))
      expect(await run(id, ago(40 * HOUR))).toEqual({ ...none, failed: 1 })
      expect(await again(id)).toBe(true)
      ix.answers = ['generating']
      expect(await run(id, new Date())).toEqual({ ...none, waiting: 1 })
      expect(await run(id, new Date(Date.now() + HOUR))).toEqual({ ...none, sent: 1 })
    })

    it('sends again after an unconfirmed send was given up, once for concurrent calls', async () => {
      const id = await issued()
      await set(id, { nextAttemptAt: ago(72 * HOUR) })
      mockSend.mockImplementationOnce(async () => {
        throw new Error('socket hang up')
      })
      await run(id, ago(72 * HOUR))
      expect(await run(id, ago(40 * HOUR))).toEqual({ ...none, failed: 1 })
      const answers = await Promise.all([again(id), again(id), again(id)])
      expect(answers.filter(Boolean)).toHaveLength(1)
      expect(await stored(id)).toMatchObject({ emailStatus: 'PENDING', emailAttempts: 0, pdfAttempts: 0 })
      expect(await run(id, new Date())).toEqual({ ...none, sent: 1 })
      // Sent: nothing left to ask for
      expect(await again(id)).toBe(false)
    })

    it.each([
      ['with nothing failed', {}],
      ['already sent', { emailStatus: 'SENT', pdfStatus: 'FAILED' }],
      ['under a credit note', { status: 'CREDIT_NOTE_REQUIRED', emailStatus: 'FAILED' }],
      ['not issued', { status: 'RETRYING', emailStatus: 'FAILED' }],
    ])('refuses an invoice %s', async (_label, data) => {
      const id = await issued()
      await set(id, data)
      const before = await stored(id)
      expect(await again(id)).toBe(false)
      expect(await stored(id)).toEqual(before)
    })
  })

  it('leaves an invoice another run took after it was listed', async () => {
    const first = await issued()
    const second = await issued()
    await set(first, { nextAttemptAt: new Date(T0.getTime() - MINUTE) })
    ix.onDownload = async () => {
      ix.onDownload = undefined
      await set(second, { lockedAt: T0 })
    }
    expect(await delivery.processInvoiceDeliveries({ bookingIds: [first, second], now: T0 })).toEqual({ ...none, sent: 1 })
    expect(mockSend).toHaveBeenCalledTimes(1)
  })

  describe('a send blocked by the sender configuration', () => {
    const DAY = 24 * HOUR
    const GIVEN_UP = (number: string | null) =>
      `Fatura não enviada | A fatura ${number} de Ana Sousa não foi enviada: o envio está bloqueado há 7 dias. A causa é a configuração do envio (domínio do remetente na Resend, RESEND_API_KEY, RESEND_FROM_EMAIL) ou um endereço do hóspede que a Resend recusa. Depois de corrigir, pode reenviá-la no painel de faturação.`

    /** Runs each retry when it falls due, returning the waits in minutes. */
    async function retries(id: string, count: number) {
      const waits: number[] = []
      let now = (await stored(id)).nextAttemptAt
      for (let i = 0; i < count; i++) {
        await run(id, now)
        const next = (await stored(id)).nextAttemptAt
        waits.push((next.getTime() - now.getTime()) / MINUTE)
        now = next
      }
      return waits
    }

    it('waits longer each time, up to six hours', async () => {
      const id = await issued()
      mockSend.mockImplementation(refused(403))
      expect(await retries(id, 10)).toEqual([5, 10, 20, 40, 80, 160, 320, 360, 360, 360])
    })

    it('gives up after seven days, saying both causes once, and can be sent again', async () => {
      const id = await issued()
      mockSend.mockImplementation(refused(403))
      await run(id)
      expect(await run(id, later(7 * DAY - MINUTE))).toEqual({ ...none, retrying: 1 })
      expect(await run(id, later(8 * DAY))).toEqual({ ...none, failed: 1 })
      expect(await stored(id)).toMatchObject({ status: 'ISSUED', emailStatus: 'FAILED', emailAttempts: 0, lockedAt: null })
      expect(await run(id, later(9 * DAY))).toEqual(none)
      expect((await messages(id)).sort()).toEqual([BLOCKED, GIVEN_UP((await stored(id)).documentNumber)].sort())

      mockSend.mockImplementation(resend)
      expect(await delivery.requestInvoiceDelivery((await stored(id)).id)).toBe(true)
      expect(await run(id, new Date())).toEqual({ ...none, sent: 1 })
    })

    it('counts the seven days again after another kind of failure', async () => {
      const id = await issued()
      mockSend.mockImplementation(refused(403))
      await run(id)
      mockSend.mockImplementationOnce(refused(429, 'rate_limit_exceeded'))
      await run(id, later(DAY))
      expect(await run(id, later(8 * DAY))).toEqual({ ...none, retrying: 1 })
      expect(await run(id, later(14 * DAY))).toEqual({ ...none, retrying: 1 })
      expect(await run(id, later(15 * DAY + MINUTE))).toEqual({ ...none, failed: 1 })
    })

    it('saves the give-up only with its notice', async () => {
      const id = await issued()
      mockSend.mockImplementation(refused(403))
      await run(id)
      await refusingNotices(id, async () => {
        await run(id, later(8 * DAY))
        expect((await stored(id)).emailStatus).toBe('PENDING')
      })
      expect(await run(id, later(9 * DAY))).toEqual({ ...none, failed: 1 })
      expect(await messages(id)).toHaveLength(2)
    })

    it.each(['RESEND_API_KEY', 'RESEND_FROM_EMAIL'])('does not touch InvoiceXpress while %s is missing', async (name) => {
      const id = await issued()
      const value = process.env[name]
      delete process.env[name]
      try {
        logError.mockClear()
        await run(id)
        expect(logError.mock.calls.map(([scope, error, context]) => [scope, String(error), context])).toEqual([
          ['invoiceDelivery', `Invoice email blocked: ${name} is not set`, { invoiceId: (await stored(id)).id }],
        ])
      } finally {
        process.env[name] = value
      }
    })

    it.each(['RESEND_API_KEY', 'RESEND_FROM_EMAIL'])('waits longer each time while %s is missing', async (name) => {
      const id = await issued()
      const value = process.env[name]
      delete process.env[name]
      try {
        expect(await retries(id, 3)).toEqual([5, 10, 20])
        expect(ix.requests).toEqual([])
        expect(mockSend).not.toHaveBeenCalled()
        expect(await stored(id)).toMatchObject({ emailStatus: 'PENDING', emailAttempts: 0, pdfAttempts: 0 })
        expect(await log(id)).toEqual(Array(3).fill(['SEND_EMAIL', 'RETRYABLE_ERROR', 'NOT_CONFIGURED']))
        expect(await messages(id)).toEqual([BLOCKED])
        expect(await run(id, later(8 * DAY))).toEqual({ ...none, failed: 1 })
      } finally {
        process.env[name] = value
      }
    })
  })
})
