/**
 * InvoiceXpress HTTP client (S6, S8, S10). `fetch` is mocked: no request leaves the machine.
 */
import { inspect } from 'node:util'
import {
  checkConnection,
  createInvoiceReceiptDraft,
  downloadPdf,
  finalizeInvoiceReceipt,
  getInvoiceReceipt,
  getInvoiceReceiptPdf,
  listSequences,
  listTaxes,
  MAX_PDF_BYTES,
  PDF_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  updateInvoiceReceiptDraft,
  type NewInvoiceReceipt,
} from '@/domains/invoicing/lib/invoicexpress/client'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'

const KEY = 'secret+key/123'
const BASE = 'https://api-v3.app.invoicexpress.com'

const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>()
const originalFetch = global.fetch
const originalKey = process.env.INVOICEXPRESS_API_KEY

beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock
  process.env.INVOICEXPRESS_API_KEY = KEY
})

afterEach(() => {
  jest.useRealTimers()
})

afterAll(() => {
  global.fetch = originalFetch
  if (originalKey === undefined) delete process.env.INVOICEXPRESS_API_KEY
  else process.env.INVOICEXPRESS_API_KEY = originalKey
})

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function sent(index = 0) {
  const [input, init] = fetchMock.mock.calls[index]
  const url = new URL(String(input))
  return {
    method: init?.method,
    origin: url.origin,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    init,
  }
}

async function failure(promise: Promise<unknown>): Promise<InvoiceXpressError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof InvoiceXpressError) return error
    throw error
  }
  throw new Error('Expected the call to fail')
}

function expectNoKey(error: InvoiceXpressError) {
  const forms = [
    error.message,
    String(error.stack),
    String(error),
    JSON.stringify(error),
    JSON.stringify(error, Object.getOwnPropertyNames(error)),
    inspect(error, { depth: 10, showHidden: true }),
  ]
  for (const form of forms) {
    expect(form).not.toContain(KEY)
    expect(form).not.toContain(encodeURIComponent(KEY))
    expect(form).not.toContain('secret')
  }
  expect(error.cause).toBeUndefined()
}

/** A fetch that never answers and rejects the way the platform does when aborted. */
function hang() {
  fetchMock.mockImplementation(
    (input, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error(`aborted ${String(input)}`)))
      }),
  )
}

const summaryDocument = {
  invoice_receipt: {
    id: 42,
    status: 'draft',
    date: '2026-12-31',
    sequence_number: null,
    sequence_id: 7,
    permalink: 'https://example.test/documents/tok',
    unknown_field: { ignored: true },
    summary: { total: 221.4, before_taxes: 180, taxes: 41.4 },
  },
}

const newInvoice: NewInvoiceReceipt = {
  proprietaryUid: 'invoice:b1',
  date: '2026-12-31',
  sequenceId: 7,
  taxExemption: 'M10',
  client: {
    name: 'Ana Silva',
    code: 'guest-b1',
    email: 'ana@example.test',
    fiscalId: '123456789',
    address: 'Rua A 1',
    postalCode: '1000-001',
    city: 'Lisboa',
    country: 'Portugal',
  },
  items: [
    { name: 'Alojamento', description: '3 noites', unitPriceCents: 22140, tax: { name: 'IVA6' } },
    { name: 'Limpeza', unitPriceCents: 1999, tax: { name: 'IVA6' } },
  ],
}

const operations: [string, () => Promise<unknown>, 'read' | 'write'][] = [
  ['create', () => createInvoiceReceiptDraft(newInvoice), 'write'],
  ['finalize', () => finalizeInvoiceReceipt(42), 'write'],
  ['update', () => updateInvoiceReceiptDraft(42, newInvoice), 'write'],
  ['get', () => getInvoiceReceipt(42), 'read'],
  ['pdf', () => getInvoiceReceiptPdf(42), 'read'],
  ['taxes', () => listTaxes(), 'read'],
  ['sequences', () => listSequences(), 'read'],
  ['connection', () => checkConnection(), 'read'],
]

describe('requests', () => {
  it('creates an invoice_receipt draft with gross prices and the proprietary uid', async () => {
    fetchMock.mockResolvedValue(json(summaryDocument, 201))

    const document = await createInvoiceReceiptDraft(newInvoice)

    expect(sent()).toMatchObject({
      method: 'POST',
      origin: BASE,
      path: '/api/v3/invoice_receipts',
      query: { api_key: KEY },
    })
    expect(sent().body).toEqual({
      proprietary_uid: 'invoice:b1',
      invoice_receipt: {
        date: '2026-12-31',
        prices_include_tax: true,
        sequence_id: 7,
        tax_exemption: 'M10',
        client: {
          name: 'Ana Silva',
          code: 'guest-b1',
          email: 'ana@example.test',
          fiscal_id: '123456789',
          address: 'Rua A 1',
          postal_code: '1000-001',
          city: 'Lisboa',
          country: 'Portugal',
        },
        items: [
          { name: 'Alojamento', description: '3 noites', unit_price: 221.4, quantity: '1', tax: { name: 'IVA6' } },
          { name: 'Limpeza', unit_price: 19.99, quantity: '1', tax: { name: 'IVA6' } },
        ],
      },
    })
    expect(sent().init?.headers).toMatchObject({ 'Content-Type': 'application/json', Accept: 'application/json' })
    expect(document).toEqual({
      id: 42,
      status: 'draft',
      date: '2026-12-31',
      totalCents: 22140,
      beforeTaxesCents: 18000,
      taxesCents: 4140,
      sequenceNumber: null,
      sequenceId: 7,
      atcud: null,
      permalink: 'https://example.test/documents/tok',
      clientTaxNumber: null,
      documentType: null,
    })
  })

  it.each([
    ['client.fiscal_id', { client: { id: 1, fiscal_id: '123456789' } }, '123456789'],
    ['the root fiscal_id', { fiscal_id: '501442600', client: { id: 1 } }, '501442600'],
    ['an empty value', { client: { fiscal_id: '' } }, null],
    ['no value', { client: { name: 'Ana' } }, null],
  ])('exposes the client tax number from %s', async (_, override, expected) => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(json({ invoice_receipt: { ...summaryDocument.invoice_receipt, ...override } })),
    )

    await expect(getInvoiceReceipt(42)).resolves.toMatchObject({ clientTaxNumber: expected })
    await expect(createInvoiceReceiptDraft(newInvoice)).resolves.toMatchObject({ clientTaxNumber: expected })
  })

  it.each([
    ['a number in client.fiscal_id', { client: { fiscal_id: 501442600 } }, '501442600'],
    ['a number in the root fiscal_id', { fiscal_id: 501442600 }, '501442600'],
    ['an object', { client: { fiscal_id: { value: '1' } } }, null],
    ['a boolean', { fiscal_id: true }, null],
    ['a list', { client: { fiscal_id: ['501442600'] } }, null],
  ])('stays readable with %s as the tax number', async (_, override, expected) => {
    fetchMock.mockResolvedValue(json({ invoice_receipt: { ...summaryDocument.invoice_receipt, ...override } }))

    await expect(getInvoiceReceipt(42)).resolves.toMatchObject({ id: 42, clientTaxNumber: expected })
  })

  it.each([
    [{ type: 'InvoiceReceipt' }, 'InvoiceReceipt'],
    [{ type: 'Invoice' }, 'Invoice'],
    [{ type: 5 }, '5'],
    [{ type: '' }, null],
    [{ type: null }, null],
    [{}, null],
  ])('exposes the document type of %j', async (override, expected) => {
    fetchMock.mockResolvedValue(json({ invoice_receipt: { ...summaryDocument.invoice_receipt, ...override } }))

    await expect(getInvoiceReceipt(42)).resolves.toMatchObject({ documentType: expected })
  })

  it('updates a draft with the whole body of a create, without the proprietary uid', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json(summaryDocument)))
    await createInvoiceReceiptDraft(newInvoice)

    await expect(updateInvoiceReceiptDraft(42, newInvoice)).resolves.toMatchObject({ id: 42 })

    expect(sent(1)).toMatchObject({ method: 'PUT', path: '/api/v3/invoice_receipts/42', query: { api_key: KEY } })
    const { invoice_receipt } = sent(0).body as { invoice_receipt: unknown }
    expect(sent(1).body).toStrictEqual({ invoice_receipt })
  })

  it.each([
    ['0.07', 7],
    ['19.99', 1999],
    [0.29, 29],
    [1.005001, 101],
  ])('rounds %s euros to %i cents', async (total, cents) => {
    fetchMock.mockResolvedValue(
      json({
        invoice_receipt: { ...summaryDocument.invoice_receipt, summary: { total, before_taxes: total, taxes: total } },
      }),
    )

    await expect(getInvoiceReceipt(42)).resolves.toMatchObject({
      totalCents: cents,
      beforeTaxesCents: cents,
      taxesCents: cents,
    })
  })

  it('omits the optional fields that are not given', async () => {
    fetchMock.mockResolvedValue(json(summaryDocument, 201))

    await createInvoiceReceiptDraft({
      proprietaryUid: 'invoice:b2',
      date: '2026-12-31',
      client: { name: 'Consumidor Final' },
      items: [{ name: 'Alojamento', unitPriceCents: 100 }],
    })

    expect(sent().body).toStrictEqual({
      proprietary_uid: 'invoice:b2',
      invoice_receipt: {
        date: '2026-12-31',
        prices_include_tax: true,
        client: { name: 'Consumidor Final' },
        items: [{ name: 'Alojamento', unit_price: 1, quantity: '1' }],
      },
    })
  })

  it('gets a document by id', async () => {
    fetchMock.mockResolvedValue(json(summaryDocument))

    await expect(getInvoiceReceipt(42)).resolves.toMatchObject({ id: 42, totalCents: 22140 })
    expect(sent()).toMatchObject({ method: 'GET', path: '/api/v3/invoice_receipts/42', query: { api_key: KEY } })
    expect(sent().body).toBeUndefined()
  })

  it('finalizes and normalizes root totals, string amounts and dd/mm/yyyy dates', async () => {
    fetchMock.mockResolvedValue(
      json({
        invoice: {
          id: 42,
          status: 'settled',
          date: '31/12/2026',
          sequence_number: '1/RG',
          atcud: 'ABCD-1',
          total: '241.39',
          before_taxes: '227.73',
          taxes: 13.66,
        },
      }),
    )

    const document = await finalizeInvoiceReceipt(42)

    expect(sent()).toMatchObject({
      method: 'PUT',
      path: '/api/v3/invoice_receipts/42/change-state.json',
      query: { api_key: KEY },
      body: { invoice_receipt: { state: 'finalized' } },
    })
    expect(document).toMatchObject({
      status: 'finalized',
      date: '2026-12-31',
      totalCents: 24139,
      beforeTaxesCents: 22773,
      taxesCents: 1366,
      sequenceNumber: '1/RG',
      atcud: 'ABCD-1',
      sequenceId: null,
      permalink: null,
    })
  })

  it.each([
    ['draft', 'draft'],
    ['final', 'finalized'],
    ['finalized', 'finalized'],
    ['sent', 'finalized'],
    ['settled', 'finalized'],
    ['second_copy', 'finalized'],
    ['canceled', 'canceled'],
    ['deleted', 'deleted'],
  ])('maps status %s to %s', async (status, expected) => {
    fetchMock.mockResolvedValue(json({ invoice_receipt: { ...summaryDocument.invoice_receipt, status } }))

    await expect(getInvoiceReceipt(42)).resolves.toMatchObject({ status: expected })
  })

  it('returns the PDF URL on 200', async () => {
    fetchMock.mockResolvedValue(json({ pdf: { url: 'https://files.example.test/a.pdf' } }))

    await expect(getInvoiceReceiptPdf(42)).resolves.toEqual({
      status: 'ready',
      url: 'https://files.example.test/a.pdf',
    })
    expect(sent()).toMatchObject({ method: 'GET', path: '/api/v3/invoice_receipts/42/pdf', query: { api_key: KEY } })
  })

  it('returns "generating" on 202 without polling', async () => {
    fetchMock.mockResolvedValue(json({ pdf: { message: 'PDF file is being generated' } }, 202))

    await expect(getInvoiceReceiptPdf(42)).resolves.toEqual({ status: 'generating' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['an empty body', ''],
    ['another shape', '{"message":"wait"}'],
    ['a body that is not JSON', '<html>'],
  ])('returns "generating" on 202 with %s', async (_, body) => {
    fetchMock.mockResolvedValue(new Response(body, { status: 202 }))

    await expect(getInvoiceReceiptPdf(42)).resolves.toEqual({ status: 'generating' })
  })

  it('does not take a 200 without a URL as ready', async () => {
    fetchMock.mockResolvedValue(json({ pdf: { message: 'PDF file is being generated' } }))

    await expect(failure(getInvoiceReceiptPdf(42))).resolves.toMatchObject({ kind: 'temporary', status: 200 })
  })

  it('lists taxes', async () => {
    fetchMock.mockResolvedValue(
      json({ taxes: [{ id: 1, name: 'IVA6', value: 6, code: 'RED', region: 'PT', default_tax: 0 }] }),
    )

    await expect(listTaxes()).resolves.toEqual([
      { id: 1, name: 'IVA6', value: 6, code: 'RED', region: 'PT', isDefault: false },
    ])
    expect(sent()).toMatchObject({ method: 'GET', path: '/api/v3/taxes', query: { api_key: KEY } })
  })

  it('lists the sequences that are not archived, across every page', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ sequences: [{ id: '7', serie_name: 'RG', is_default: true }], totals: { pages: 2 } }),
      )
      .mockResolvedValueOnce(
        json({ sequences: [{ id: 8, serie_name: 'OLD', is_default: false }], totals: { pages: 2 } }),
      )

    await expect(listSequences()).resolves.toEqual([
      { id: 7, name: 'RG', isDefault: true },
      { id: 8, name: 'OLD', isDefault: false },
    ])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sent(0)).toMatchObject({
      method: 'GET',
      path: '/api/v3/sequences',
      query: { api_key: KEY, archived: 'false', per_page: '100', page: '1' },
    })
    expect(sent(1).query.page).toBe('2')
  })

  it('reads up to ten pages of sequences', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ sequences: [], totals: { pages: 10 } })))

    await expect(listSequences()).resolves.toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(10)
  })

  it('fails instead of returning a cut list of sequences', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(json({ sequences: [{ id: 1, serie_name: 'A' }], totals: { pages: 11 } })),
    )

    const error = await failure(listSequences())

    expect(error.kind).toBe('rejected')
    expect(error.message).toContain('too many sequences')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('checks the connection by reading the account', async () => {
    fetchMock.mockResolvedValue(json({ account: { organization_name: 'Casa Mo', other: 1 } }))

    await expect(checkConnection()).resolves.toEqual({ organizationName: 'Casa Mo' })
    expect(sent()).toMatchObject({ method: 'GET', path: '/api/v3/accounts', query: { api_key: KEY } })
  })

  it('never follows a redirect with the key', async () => {
    fetchMock.mockResolvedValue(json({ account: { organization_name: 'Casa Mo' } }))

    await checkConnection()

    expect(sent().init?.redirect).toBe('error')
  })
})

describe('errors', () => {
  it.each(operations)('%s: no key configured means no request', async (_, call) => {
    delete process.env.INVOICEXPRESS_API_KEY

    const error = await failure(call())

    expect(error.kind).toBe('not_configured')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [401, 'unauthorized', 'unauthorized'],
    [403, 'unauthorized', 'unauthorized'],
    [400, 'rejected', 'rejected'],
    [404, 'rejected', 'rejected'],
    [422, 'rejected', 'rejected'],
    [408, 'temporary', 'unknown_outcome'],
    [409, 'rejected', 'unknown_outcome'],
    [429, 'temporary', 'temporary'],
    [500, 'temporary', 'unknown_outcome'],
    [502, 'temporary', 'unknown_outcome'],
    [503, 'temporary', 'unknown_outcome'],
    [504, 'temporary', 'unknown_outcome'],
  ])('HTTP %i is %s on a read and %s on a write, without retrying', async (status, read, write) => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(json({ errors: [{ error: `bad key ${KEY} ${encodeURIComponent(KEY)}` }] }, status)),
    )

    for (const [, call, mode] of operations) {
      fetchMock.mockClear()
      const error = await failure(call())

      expect(error.kind).toBe(mode === 'write' ? write : read)
      expect(error.status).toBe(status)
      expect(error.providerMessages).toEqual(['bad key [redacted] [redacted]'])
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expectNoKey(error)
    }
  })

  it.each(['a b!\'()*~z', 'ab+/=cd+/=', 'clé ñ&?#%'])('redacts every encoding of the key %s', async (key) => {
    process.env.INVOICEXPRESS_API_KEY = key
    fetchMock.mockImplementation((input) => {
      const inUrl = new URL(String(input)).search.replace('?api_key=', '')
      const lower = (value: string) => value.replace(/%[0-9A-F]{2}/g, (code) => code.toLowerCase())
      const forms = [key, inUrl, encodeURIComponent(key), lower(inUrl), lower(encodeURIComponent(key))]
      return Promise.resolve(json({ errors: forms.map((form) => ({ error: `<${form}>` })) }, 422))
    })

    const error = await failure(getInvoiceReceipt(42))

    expect(error.providerMessages).toEqual(Array(5).fill('<[redacted]>'))
  })

  it('truncates and limits the provider messages, redacting before cutting', async () => {
    const long = `${'x'.repeat(195)}${KEY}`
    fetchMock.mockResolvedValue(json({ errors: Array.from({ length: 20 }, () => ({ error: long })) }, 422))

    const error = await failure(getInvoiceReceipt(42))

    expect(error.providerMessages).toHaveLength(5)
    for (const message of error.providerMessages) expect(message).toBe(`${'x'.repeat(195)}[reda`)
    expectNoKey(error)
  })

  it('keeps the status when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response(`<html>${KEY}</html>`, { status: 502 }))

    const error = await failure(getInvoiceReceipt(42))

    expect(error).toMatchObject({ kind: 'temporary', status: 502, providerMessages: [] })
    expectNoKey(error)
  })

  it.each(operations)('%s: connection loss', async (_, call, mode) => {
    fetchMock.mockImplementation((input) =>
      Promise.reject(new TypeError(`fetch failed ${String(input)}`, { cause: new Error(String(input)) })),
    )

    const error = await failure(call())

    expect(error.kind).toBe(mode === 'write' ? 'unknown_outcome' : 'temporary')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expectNoKey(error)
  })

  it.each(operations)('%s: timeout', async (_, call, mode) => {
    jest.useFakeTimers()
    hang()

    const pending = failure(call())
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)
    const error = await pending

    expect(error.kind).toBe(mode === 'write' ? 'unknown_outcome' : 'temporary')
    expectNoKey(error)
  })

  it.each([
    'ENOTFOUND',
    'EAI_AGAIN',
    'ECONNRESET',
    'ECONNREFUSED',
    'ETIMEDOUT',
    'CERT_HAS_EXPIRED',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'ERR_TLS_CERT_ALTNAME_INVALID',
  ])('keeps the network cause code %s', async (code) => {
    fetchMock.mockImplementation((input) =>
      Promise.reject(
        new TypeError(`fetch failed ${String(input)}`, { cause: Object.assign(new Error(String(input)), { code }) }),
      ),
    )

    for (const call of [() => getInvoiceReceipt(42), () => downloadPdf('https://files.example.test/a.pdf')]) {
      const error = await failure(call())

      expect(error.causeCode).toBe(code)
      expect(error.message).toContain(code)
      expectNoKey(error)
    }
  })

  it('drops a cause code that is not on the list', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed', { cause: { code: `E_${KEY}` } }))

    const error = await failure(getInvoiceReceipt(42))

    expect(error.causeCode).toBeNull()
    expectNoKey(error)
  })

  it.each([
    [{ status: KEY }, ['invoice_receipt.status']],
    [{ id: null, date: KEY }, ['invoice_receipt.id', 'invoice_receipt.date']],
    [{ summary: { total: KEY, before_taxes: 1 } }, ['invoice_receipt.summary.total', 'invoice_receipt.summary.taxes']],
  ])('names the failing fields of %j without their values', async (override, fields) => {
    fetchMock.mockResolvedValue(json({ invoice_receipt: { ...summaryDocument.invoice_receipt, ...override } }))

    const error = await failure(getInvoiceReceipt(42))

    expect(error.invalidFields).toEqual(fields)
    expect(error.message).toContain(fields.join(', '))
    expectNoKey(error)
  })

  it('names failing fields inside lists', async () => {
    fetchMock.mockResolvedValue(json({ taxes: [{ id: 1, value: KEY }] }))

    const error = await failure(listTaxes())

    expect(error.invalidFields).toEqual(['taxes.0.value'])
    expectNoKey(error)
  })

  /** Headers arrive, then the body never does, until the request is aborted. */
  function stallBody(status = 200) {
    fetchMock.mockImplementation((_, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          init?.signal?.addEventListener('abort', () => controller.error(new Error('aborted')))
        },
      })
      return Promise.resolve(new Response(body, { status }))
    })
  }

  it.each(operations)('%s: a stalled body times out', async (_, call, mode) => {
    jest.useFakeTimers()
    stallBody()

    const pending = failure(call())
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS)

    await expect(pending).resolves.toMatchObject({ kind: mode === 'write' ? 'unknown_outcome' : 'temporary' })
  }, 1000)

  it('a stalled PDF body times out', async () => {
    jest.useFakeTimers()
    stallBody()

    const pending = failure(downloadPdf('https://files.example.test/a.pdf'))
    await jest.advanceTimersByTimeAsync(PDF_TIMEOUT_MS)

    await expect(pending).resolves.toMatchObject({ kind: 'temporary' })
  }, 1000)

  it.each(operations)('%s: malformed success body', async (_, call, mode) => {
    fetchMock.mockImplementation(() => Promise.resolve(json({ nothing: KEY })))

    const error = await failure(call())

    expect(error.kind).toBe(mode === 'write' ? 'unknown_outcome' : 'temporary')
    expectNoKey(error)
  })

  it.each([
    ['an unknown status', { status: 'mystery' }],
    ['an impossible date', { date: 'yesterday' }],
    ['no total', { summary: {} }],
    ['a non-numeric total', { summary: { total: 'abc', before_taxes: 1, taxes: 0 } }],
  ])('rejects a document with %s', async (_, override) => {
    fetchMock.mockResolvedValue(json({ invoice_receipt: { ...summaryDocument.invoice_receipt, ...override } }))

    await expect(failure(getInvoiceReceipt(42))).resolves.toMatchObject({ kind: 'temporary', status: 200 })
  })

  it('treats a success body that is not JSON as unknown on a write', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 201 }))

    await expect(failure(createInvoiceReceiptDraft(newInvoice))).resolves.toMatchObject({
      kind: 'unknown_outcome',
    })
  })
})

describe('downloadPdf', () => {
  const url = 'https://files.example.test/a.pdf?signature=abc'
  const pdf = new TextEncoder().encode('%PDF-1.7\nbody\n%%EOF')

  it('returns the bytes without sending the API key', async () => {
    fetchMock.mockResolvedValue(new Response(pdf))

    await expect(downloadPdf(url)).resolves.toEqual(pdf)

    const [input, init] = fetchMock.mock.calls[0]
    expect(String(input)).toBe(url)
    expect(init?.method).toBe('GET')
    expect(JSON.stringify(init)).not.toContain('secret')
    expect(init?.redirect).toBe('error')
  })

  it.each(['http://files.example.test/a.pdf', 'file:///etc/passwd', 'not a url'])(
    'refuses %s without a request',
    async (bad) => {
      await expect(failure(downloadPdf(bad))).resolves.toMatchObject({ kind: 'rejected' })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it('refuses content that is not a PDF', async () => {
    fetchMock.mockResolvedValue(new Response('<html>error</html>', { headers: { 'content-type': 'application/pdf' } }))

    await expect(failure(downloadPdf(url))).resolves.toMatchObject({ kind: 'temporary' })
  })

  it('accepts exactly 10 MiB and refuses one byte more', async () => {
    const limit = 10 * 1024 * 1024
    expect(MAX_PDF_BYTES).toBe(limit)
    const file = new Uint8Array(limit + 1)
    file.set(pdf)

    fetchMock.mockResolvedValueOnce(
      new Response(file.slice(0, limit), { headers: { 'content-length': String(limit) } }),
    )
    await expect(downloadPdf(url).then((bytes) => bytes.byteLength)).resolves.toBe(limit)

    fetchMock.mockResolvedValueOnce(new Response(file))
    await expect(failure(downloadPdf(url))).resolves.toMatchObject({ kind: 'rejected' })
  })

  it('refuses a declared size over the limit', async () => {
    fetchMock.mockResolvedValue(new Response(pdf, { headers: { 'content-length': String(MAX_PDF_BYTES + 1) } }))

    await expect(failure(downloadPdf(url))).resolves.toMatchObject({ kind: 'rejected' })
  })

  it('stops reading a body that grows over the limit', async () => {
    const cancel = jest.fn()
    const chunk = new Uint8Array(1024 * 1024).fill(32)
    fetchMock.mockResolvedValue(
      new Response(new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(chunk), cancel })),
    )

    await expect(failure(downloadPdf(url))).resolves.toMatchObject({ kind: 'rejected' })
    expect(cancel).toHaveBeenCalled()
  })

  it.each([403, 404, 500])('treats HTTP %i as temporary, since a new URL can be asked for', async (status) => {
    fetchMock.mockResolvedValue(new Response('no', { status }))

    await expect(failure(downloadPdf(url))).resolves.toMatchObject({ kind: 'temporary', status })
  })

  it('times out', async () => {
    jest.useFakeTimers()
    hang()

    const pending = failure(downloadPdf(url))
    await jest.advanceTimersByTimeAsync(PDF_TIMEOUT_MS)
    const error = await pending

    expect(error.kind).toBe('temporary')
    expect(error.message).not.toContain('signature')
  })
})

describe('provider messages', () => {
  it.each([
    ['https://api-v3.app.invoicexpress.com/x?api_key=KEY', 'a [url] b'],
    ['www.example.test/path', 'a [url] b'],
    ['api-v3.app.invoicexpress.com/invoice_receipts/1', 'a [url] b'],
    ['/api/v3/invoice_receipts?page=2', 'a [url] b'],
    ['1.5/2 and sales@example.test', 'a 1.5/2 and sales@example.test b'],
  ])('carry no URL: %s', async (text, expected) => {
    fetchMock.mockResolvedValue(json({ errors: [{ error: `a ${text} b` }] }, 422))

    const error = await failure(getInvoiceReceipt(42))

    expect(error.providerMessages).toEqual([expected])
  })
})

describe('a bounded list of sequences', () => {
  it('ends all its pages within one total time', async () => {
    jest.useFakeTimers()
    // The first page answers after 10 s, the second never
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(json({ sequences: [{ id: 1, serie_name: 'A' }], totals: { pages: 3 } })), 10_000)
        }),
    )
    hang()
    let settled: unknown
    const listing = failure(listSequences({ totalTimeoutMs: REQUEST_TIMEOUT_MS })).then((error) => (settled = error))

    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1)
    expect(settled).toBeUndefined()
    await jest.advanceTimersByTimeAsync(1)
    await listing
    expect(settled).toMatchObject({ kind: 'temporary', message: 'InvoiceXpress list sequences timed out' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
