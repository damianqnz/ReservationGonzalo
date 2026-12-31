/**
 * InvoiceXpress API v3 client. Server only: it reads the API key from the environment.
 * No database access, business rules or retries. Failures are `InvoiceXpressError`.
 */
import { InvoiceXpressError } from './errors'
import { apiRequest, networkError } from './http'
import {
  accountResponseSchema,
  documentResponseSchema,
  pdfResponseSchema,
  sequencesResponseSchema,
  taxesResponseSchema,
  type InvoiceXpressDocument,
  type InvoiceXpressPdf,
} from './schemas'

export { REQUEST_TIMEOUT_MS } from './http'
export type { InvoiceXpressDocument, InvoiceXpressDocumentStatus, InvoiceXpressPdf } from './schemas'

export const PDF_TIMEOUT_MS = 30_000
export const MAX_PDF_BYTES = 10 * 1024 * 1024
const DOCUMENTS = '/api/v3/invoice_receipts'
const MAX_SEQUENCE_PAGES = 10

export interface NewInvoiceReceipt {
  /** Idempotency key: a repeated value returns the document already created with it. */
  proprietaryUid: string
  /** YYYY-MM-DD */
  date: string
  sequenceId?: number
  /** AT exemption code, e.g. M10 */
  taxExemption?: string
  client: {
    name: string
    /** Without it the provider matches an existing client by name. */
    code?: string
    email?: string
    fiscalId?: string
    address?: string
    postalCode?: string
    city?: string
    country?: string
  }
  items: {
    name: string
    description?: string
    /** Price with tax included; quantity is always 1. */
    unitPriceCents: number
    tax?: { id?: number; name?: string; value?: number }
  }[]
}

export interface InvoiceXpressTax {
  id: number
  name: string | null
  value: number
  code: string | null
  region: string | null
  isDefault: boolean
}

export interface InvoiceXpressSequence {
  id: number
  name: string
  isDefault: boolean
}

/** The document fields, which create and update share. */
function invoiceReceiptBody(input: NewInvoiceReceipt) {
  const { client } = input
  return {
    date: input.date,
    prices_include_tax: true,
    sequence_id: input.sequenceId,
    tax_exemption: input.taxExemption,
    client: {
      name: client.name,
      code: client.code,
      email: client.email,
      fiscal_id: client.fiscalId,
      address: client.address,
      postal_code: client.postalCode,
      city: client.city,
      country: client.country,
    },
    items: input.items.map((item) => ({
      name: item.name,
      description: item.description,
      unit_price: item.unitPriceCents / 100,
      quantity: '1',
      tax: item.tax,
    })),
  }
}

/** Creates an invoice_receipt as a draft. */
export async function createInvoiceReceiptDraft(input: NewInvoiceReceipt): Promise<InvoiceXpressDocument> {
  return apiRequest({
    operation: 'create document',
    method: 'POST',
    path: DOCUMENTS,
    body: { proprietary_uid: input.proprietaryUid, invoice_receipt: invoiceReceiptBody(input) },
    schema: documentResponseSchema,
  })
}

/**
 * Replaces a draft's content. The whole document is sent: the items replace the stored ones, and
 * what a partial body keeps is not documented. No `proprietary_uid`: a repeated one is documented
 * to return the existing document instead of writing.
 */
export async function updateInvoiceReceiptDraft(
  id: number,
  input: NewInvoiceReceipt,
): Promise<InvoiceXpressDocument> {
  return apiRequest({
    operation: 'update document',
    method: 'PUT',
    path: `${DOCUMENTS}/${id}`,
    body: { invoice_receipt: invoiceReceiptBody(input) },
    schema: documentResponseSchema,
  })
}

/** Reads a document's current state. */
export async function getInvoiceReceipt(id: number): Promise<InvoiceXpressDocument> {
  return apiRequest({
    operation: 'get document',
    method: 'GET',
    path: `${DOCUMENTS}/${id}`,
    schema: documentResponseSchema,
  })
}

/** Turns a draft into an issued fiscal document. */
export async function finalizeInvoiceReceipt(id: number): Promise<InvoiceXpressDocument> {
  return apiRequest({
    operation: 'finalize document',
    method: 'PUT',
    path: `${DOCUMENTS}/${id}/change-state.json`,
    body: { invoice_receipt: { state: 'finalized' } },
    schema: documentResponseSchema,
  })
}

/** Asks for the PDF link once; `generating` means ask again later. */
export async function getInvoiceReceiptPdf(id: number): Promise<InvoiceXpressPdf> {
  return apiRequest<InvoiceXpressPdf>({
    operation: 'get PDF',
    method: 'GET',
    path: `${DOCUMENTS}/${id}/pdf`,
    schema: pdfResponseSchema,
    accepted: { status: 'generating' },
  })
}

/** Downloads the PDF from the link the provider returned. The API key is not sent there. */
export async function downloadPdf(url: string): Promise<Uint8Array> {
  if (URL.parse(url)?.protocol !== 'https:') {
    throw new InvoiceXpressError('rejected', 'The PDF link is not an https URL')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    })
    if (!response.ok) {
      // A signed link can expire: any failure is worth asking for a new one
      throw new InvoiceXpressError('temporary', `PDF download failed with HTTP ${response.status}`, response.status)
    }
    const bytes = await readLimited(response)
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') {
      throw new InvoiceXpressError('temporary', 'The downloaded file is not a PDF')
    }
    return bytes
  } catch (error) {
    if (error instanceof InvoiceXpressError) throw error
    throw networkError('temporary', 'PDF download', controller.signal.aborted, error)
  } finally {
    clearTimeout(timer)
  }
}

async function readLimited(response: Response): Promise<Uint8Array> {
  const tooLarge = () => new InvoiceXpressError('rejected', 'The PDF is larger than the limit')
  if (Number(response.headers.get('content-length')) > MAX_PDF_BYTES) {
    await response.body?.cancel()
    throw tooLarge()
  }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body?.getReader()
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_PDF_BYTES) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

/** Tax rates configured in the account. */
export async function listTaxes(): Promise<InvoiceXpressTax[]> {
  const data = await apiRequest({
    operation: 'list taxes',
    method: 'GET',
    path: '/api/v3/taxes',
    schema: taxesResponseSchema,
  })
  return data.taxes.map((tax) => ({
    id: tax.id,
    name: tax.name ?? null,
    value: tax.value,
    code: tax.code ?? null,
    region: tax.region ?? null,
    isDefault: tax.default_tax === 1,
  }))
}

/**
 * Series that are not archived, from every page; fails rather than return part of them.
 * `totalTimeoutMs` bounds all the pages together, on top of the timeout of each one.
 */
export async function listSequences({ totalTimeoutMs }: { totalTimeoutMs?: number } = {}): Promise<
  InvoiceXpressSequence[]
> {
  const total = new AbortController()
  const timer = totalTimeoutMs === undefined ? undefined : setTimeout(() => total.abort(), totalTimeoutMs)
  try {
    return await readSequences(total.signal)
  } finally {
    clearTimeout(timer)
  }
}

async function readSequences(signal: AbortSignal): Promise<InvoiceXpressSequence[]> {
  const sequences: InvoiceXpressSequence[] = []
  let pages = 1
  for (let page = 1; page <= pages; page++) {
    const data = await apiRequest({
      operation: 'list sequences',
      method: 'GET',
      path: '/api/v3/sequences',
      query: { archived: 'false', per_page: '100', page: String(page) },
      schema: sequencesResponseSchema,
      signal,
    })
    pages = data.totals.pages
    if (pages > MAX_SEQUENCE_PAGES) {
      throw new InvoiceXpressError('rejected', 'InvoiceXpress list sequences: too many sequences to read')
    }
    for (const sequence of data.sequences) {
      sequences.push({ id: sequence.id, name: sequence.serie_name, isDefault: sequence.is_default ?? false })
    }
  }
  return sequences
}

/** Read-only check that the key works. */
export async function checkConnection(): Promise<{ organizationName: string | null }> {
  const data = await apiRequest({
    operation: 'check connection',
    method: 'GET',
    path: '/api/v3/accounts',
    schema: accountResponseSchema,
  })
  return { organizationName: data.account.organization_name ?? null }
}
