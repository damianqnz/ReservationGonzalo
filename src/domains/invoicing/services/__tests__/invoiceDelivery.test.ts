/** @jest-environment node */
import { getInvoicePdf, invoiceFileName } from '../invoiceDeliveryService'
import { db } from '@/shared/lib/db'
import { downloadPdf, getInvoiceReceiptPdf } from '@/domains/invoicing/lib/invoicexpress/client'

jest.mock('@/shared/lib/db', () => ({ db: { invoice: { findUnique: jest.fn() } } }))
jest.mock('@/domains/invoicing/lib/invoicexpress/client', () => ({
  getInvoiceReceiptPdf: jest.fn(),
  downloadPdf: jest.fn(),
}))
jest.mock('@/domains/invoicing/services/invoiceWorker', () => ({ LOCK_MS: 300_000, MAX_ATTEMPTS: 8 }))
jest.mock('@/domains/notification/services/emailService', () => ({ EMAIL_TIMEOUT_MS: 10_000 }))
jest.mock('@/domains/notification/services/notificationService', () => ({ createNotification: jest.fn() }))

const find = db.invoice.findUnique as jest.Mock
const link = getInvoiceReceiptPdf as jest.Mock
const download = downloadPdf as jest.Mock
const issued = { status: 'ISSUED', providerDocumentId: '42', documentNumber: '12/T' }
const bytes = new TextEncoder().encode('%PDF-1.7 x')

beforeEach(() => {
  jest.resetAllMocks()
  find.mockResolvedValue(issued)
  link.mockResolvedValue({ status: 'ready', url: 'https://files.test/a' })
  download.mockResolvedValue(bytes)
})

describe('invoiceFileName', () => {
  it.each([
    ['12/T', 'fatura-12-T.pdf'],
    ['FR 2027/1', 'fatura-FR-2027-1.pdf'],
    ['../../etc/passwd', 'fatura-etc-passwd.pdf'],
    ['a"b\r\nc', 'fatura-a-b-c.pdf'],
    ['///', 'fatura.pdf'],
  ])('%p → %s', (number, name) => expect(invoiceFileName(number)).toBe(name))
})

describe('getInvoicePdf', () => {
  it.each(['ISSUED', 'CREDIT_NOTE_REQUIRED'])('returns the bytes and file name of an %s invoice', async (status) => {
    find.mockResolvedValue({ ...issued, status })
    expect(await getInvoicePdf('i1')).toEqual({ status: 'ready', bytes, fileName: 'fatura-12-T.pdf' })
    expect(link).toHaveBeenCalledWith(42)
    expect(download).toHaveBeenCalledWith('https://files.test/a')
  })

  it('says generating, downloading nothing', async () => {
    link.mockResolvedValue({ status: 'generating' })
    expect(await getInvoicePdf('i1')).toEqual({ status: 'generating' })
    expect(download).not.toHaveBeenCalled()
  })

  it.each([
    ['unknown', null],
    ['not issued', { ...issued, status: 'DRAFT_CREATED' }],
    ['failed', { ...issued, status: 'FAILED' }],
    ['without a number', { ...issued, documentNumber: null }],
  ])('is unavailable for an invoice that is %s, asking the provider nothing', async (_label, row) => {
    find.mockResolvedValue(row)
    expect(await getInvoicePdf('i1')).toEqual({ status: 'unavailable' })
    expect(link).not.toHaveBeenCalled()
  })
})
