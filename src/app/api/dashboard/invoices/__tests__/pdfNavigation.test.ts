/**
 * @jest-environment node
 *
 * What the host's browser gets when a PDF link cannot give a PDF.
 */
import { NextRequest, NextResponse } from 'next/server'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'
import { getInvoicePdf } from '@/domains/invoicing/services/invoiceDeliveryService'
import { GET } from '../[id]/pdf/route'
import { requireInvoice } from '../_lib/http'

jest.mock('@/domains/invoicing/services/invoiceDeliveryService', () => ({ getInvoicePdf: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('../_lib/http', () => ({
  requireInvoice: jest.fn(),
  serverError: () => new Response('{}', { status: 500 }),
}))

const PAGE = 'text/html,application/xhtml+xml,*/*;q=0.8'
const open = (accept: string | null, query = '') =>
  GET(new NextRequest(`http://x/api/dashboard/invoices/i1/pdf${query}`, { headers: accept ? { accept } : {} }), {
    params: Promise.resolve({ id: 'i1' }),
  })
const where = (res: Response) => [res.status, res.headers.get('location')]

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(requireInvoice).mockResolvedValue({ ok: true, user: { id: 'o1', role: 'OWNER' }, invoice: { id: 'i1', bookingId: 'b1' } })
})

describe('a browser opening the PDF (S14)', () => {
  it.each([
    ['being generated', () => jest.mocked(getInvoicePdf).mockResolvedValue({ status: 'generating' }), 'generating', 202],
    ['unavailable', () => jest.mocked(getInvoicePdf).mockResolvedValue({ status: 'unavailable' }), 'unavailable', 409],
    ['the provider failing', () => jest.mocked(getInvoicePdf).mockRejectedValue(new InvoiceXpressError('temporary', 'x', 503)), 'provider', 502],
    ['an internal error', () => jest.mocked(getInvoicePdf).mockRejectedValue(new Error('x')), 'error', 500],
  ])('is sent to the invoice with the reason when the PDF is %s', async (_name, arrange, reason, status) => {
    arrange()
    expect(where(await open(PAGE))).toEqual([303, `/dashboard/facturacion/i1?pdf=${reason}`])
    expect(where(await open(PAGE, '?download=1'))).toEqual([303, `/dashboard/facturacion/i1?pdf=${reason}`])
    // Any other client keeps the JSON answer
    expect((await open(null)).status).toBe(status)
    expect((await open('*/*')).status).toBe(status)
  })

  it('still gets the PDF itself when it is ready', async () => {
    jest.mocked(getInvoicePdf).mockResolvedValue({ status: 'ready', bytes: new TextEncoder().encode('%PDF-1.7'), fileName: 'f.pdf' })
    const res = await open(PAGE)
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'application/pdf'])
  })

  it.each([
    [401, '/login'],
    [404, '/dashboard/facturacion/i1'],
  ])('is not shown JSON for a %i', async (status, location) => {
    jest.mocked(requireInvoice).mockResolvedValue({ ok: false, response: NextResponse.json({}, { status }) })
    expect(where(await open(PAGE))).toEqual([303, location])
    expect((await open(null)).status).toBe(status)
    expect(getInvoicePdf).not.toHaveBeenCalled()
  })
})
