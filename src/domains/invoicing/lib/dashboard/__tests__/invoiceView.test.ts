import en from '../../../../../../messages/en.json'
import es from '../../../../../../messages/es.json'
import pt from '../../../../../../messages/pt.json'
import { InvoiceStatus, InvoiceAttemptOutcome, InvoiceAttemptStep } from '@/generated/prisma/client'
import type { InvoiceDetail } from '@/domains/invoicing/types/dashboard'
import {
  ERROR_CODES,
  attemptLabel,
  deliveryIssue,
  errorKey,
  invoiceNotice,
  invoiceOptions,
  pdfNotice,
  providerMessage,
  primaryOption,
  statusBadge,
} from '../invoiceView'

const none = { issue: false, retry: false, resend: false, pdf: false, open: false }
const invoice = (data: Partial<InvoiceDetail> = {}): InvoiceDetail => ({
  id: 'i1',
  status: 'ISSUED',
  documentNumber: 'FR A/1',
  pdfStatus: 'READY',
  emailStatus: 'SENT',
  customerName: 'Ana',
  bookingId: 'b1',
  bookingCode: 'RG-ABC123',
  checkIn: '2026-05-01',
  checkOut: '2026-05-04',
  propertyTitle: 'Casa',
  totalCents: 30000,
  netCents: 28302,
  currency: 'EUR',
  issuedAt: '2026-05-05T10:00:00.000Z',
  createdAt: '2026-05-01T10:00:00.000Z',
  series: null,
  lastError: null,
  actions: none,
  customer: { name: 'Ana', email: 'ana@x.test', taxNumber: null, address: null, postalCode: null, city: null, country: null },
  amounts: { accommodationCents: 27000, cleaningFeeCents: 3000, totalCents: 30000, currency: 'EUR', vatRate: 6, exemptionCode: null },
  atcud: null,
  attempts: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
  ...data,
})
const failedWith = (code: string, data: Partial<InvoiceDetail> = {}) =>
  invoice({ status: 'FAILED', lastError: { code, message: null }, ...data })

type Catalog = typeof en
const lookup = (catalog: Catalog, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog.Dashboard.invoicing)

describe('status pill (S14, S16)', () => {
  it('has its own words for every fiscal status, in the three languages', () => {
    const keys = Object.values(InvoiceStatus).map((status) => statusBadge({ status, lastError: null }).labelKey)
    expect(new Set(keys).size).toBe(Object.values(InvoiceStatus).length)
    for (const catalog of [en, es, pt]) {
      const words = keys.map((key) => lookup(catalog, key))
      expect(words.every((word) => typeof word === 'string' && word.length > 0)).toBe(true)
      expect(new Set(words).size).toBe(words.length)
    }
  })

  it('says an unconfirmed finalize needs checking, not that it will simply retry', () => {
    const unconfirmed = { status: 'RETRYING' as const, lastError: { code: 'FINALIZE_UNCONFIRMED', message: null } }
    expect(statusBadge(unconfirmed).labelKey).toBe('status.UNCONFIRMED')
  })

  it('adds a second indicator only to an issued invoice whose PDF or email failed', () => {
    expect(deliveryIssue(invoice({ emailStatus: 'FAILED' }))).toBe('delivery.email')
    expect(deliveryIssue(invoice({ pdfStatus: 'FAILED', emailStatus: 'PENDING' }))).toBe('delivery.pdf')
    expect(deliveryIssue(invoice())).toBeNull()
    expect(deliveryIssue(invoice({ status: 'FAILED', emailStatus: 'FAILED' }))).toBeNull()
  })
})

describe('actions offered (S14)', () => {
  it('offers only what the invoice allows, and always the booking', () => {
    expect(invoiceOptions(none)).toEqual(['booking'])
    expect(invoiceOptions({ ...none, pdf: true, open: true })).toEqual(['pdf', 'download', 'open', 'booking'])
    expect(invoiceOptions({ ...none, issue: true })).toEqual(['issue', 'booking'])
    expect(invoiceOptions({ ...none, retry: true, resend: true })).toEqual(['retry', 'resend', 'booking'])
  })

  it.each([
    ['issued', { pdf: true, open: true }, 'pdf'],
    ['waiting', { issue: true }, 'issue'],
    ['failed', { retry: true }, 'retry'],
    ['issued, not delivered', { pdf: true, resend: true }, 'resend'],
    ['nothing pending', {}, null],
  ])('puts the pending thing first: %s', (_name, allowed, expected) => {
    expect(primaryOption({ ...none, ...allowed })).toBe(expected)
  })
})

describe('error texts (S14)', () => {
  it('has a title-free explanation for every known code in the three languages', () => {
    for (const code of ERROR_CODES) {
      for (const catalog of [en, es, pt]) expect([code, typeof lookup(catalog, errorKey(code))]).toEqual([code, 'string'])
    }
  })

  it('falls back to a generic text for an unknown or missing code', () => {
    expect(errorKey('SOMETHING_NEW')).toBe('errors.generic')
    expect(errorKey(null)).toBe('errors.generic')
    expect(errorKey('toString')).toBe('errors.generic')
    for (const catalog of [en, es, pt]) expect(typeof lookup(catalog, 'errors.generic')).toBe('string')
  })

  it('explains the credit note and warns about an unconfirmed finalize', () => {
    expect(lookup(en, 'errors.CREDIT_NOTE_REQUIRED')).toContain('InvoiceXpress')
    expect(lookup(en, errorKey('FINALIZE_UNCONFIRMED'))).toMatch(/before .*another invoice/i)
  })
})

describe('notice above the document (S14, S16)', () => {
  it('is silent for an issued and delivered invoice', () => {
    expect(invoiceNotice(invoice())).toBeNull()
  })

  it.each([
    ['credit note', invoice({ status: 'CREDIT_NOTE_REQUIRED' }), 'errors.CREDIT_NOTE_REQUIRED'],
    ['failed', failedWith('TAX_MISMATCH'), 'errors.TAX_MISMATCH'],
    ['failed, unknown code', failedWith('BRAND_NEW'), 'errors.generic'],
    ['retrying', failedWith('temporary', { status: 'RETRYING' }), 'errors.temporary'],
    ['unconfirmed', failedWith('FINALIZE_UNCONFIRMED', { status: 'RETRYING' }), 'errors.FINALIZE_UNCONFIRMED'],
    ['waiting for the host', invoice({ status: 'PENDING', actions: { ...none, issue: true } }), 'notice.waiting'],
    ['queued', invoice({ status: 'PENDING' }), 'notice.queued'],
    ['being issued', invoice({ status: 'PROCESSING' }), 'notice.processing'],
    ['draft', invoice({ status: 'DRAFT_CREATED' }), 'notice.processing'],
  ])('says what happened when %s', (_name, value, bodyKey) => {
    expect(invoiceNotice(value)?.bodyKey).toBe(bodyKey)
  })

  it('takes the reason of a failed delivery from the newest failed delivery attempt', () => {
    const attempt = (step: 'SEND_EMAIL', errorCode: string) => ({
      id: errorCode, createdAt: '2026-05-05T10:00:00.000Z', step, outcome: 'RETRYABLE_ERROR' as const,
      httpStatus: null, errorCode, message: null,
    })
    const items = [attempt('SEND_EMAIL', 'DELIVERY_REQUESTED'), attempt('SEND_EMAIL', 'SENDER_NOT_VERIFIED')]
    const value = invoice({ emailStatus: 'FAILED', attempts: { items, total: 2, page: 1, pageSize: 20, totalPages: 1 } })
    expect(invoiceNotice(value)).toMatchObject({ titleKey: 'notice.deliveryTitle', bodyKey: 'errors.SENDER_NOT_VERIFIED' })
    expect(invoiceNotice(invoice({ emailStatus: 'FAILED' }))?.bodyKey).toBe('errors.generic')
  })
})

describe('history in plain words (S14)', () => {
  it('names every step and outcome in the three languages', () => {
    for (const step of Object.values(InvoiceAttemptStep)) {
      for (const outcome of Object.values(InvoiceAttemptOutcome)) {
        const { stepKey, resultKey } = attemptLabel({ step, outcome, errorCode: null })
        for (const catalog of [en, es, pt]) {
          expect(typeof lookup(catalog, stepKey)).toBe('string')
          expect(typeof lookup(catalog, resultKey)).toBe('string')
        }
      }
    }
  })

  it('does not call a note of the services a failure', () => {
    for (const errorCode of ['DELIVERY_REQUESTED', 'SETTINGS_REFRESH', 'PDF_GENERATING', 'SEND_UNCONFIRMED']) {
      const { resultKey } = attemptLabel({ step: 'SEND_EMAIL', outcome: 'RETRYABLE_ERROR', errorCode })
      expect(resultKey).toBe(`history.notes.${errorCode}`)
      for (const catalog of [en, es, pt]) expect(typeof lookup(catalog, resultKey)).toBe('string')
    }
  })
})

describe('what InvoiceXpress said on a refusal (S14)', () => {
  const message = 'InvoiceXpress create document failed with HTTP 422; Fiscal id is invalid'

  it('is shown for a rejected request only', () => {
    expect(providerMessage('rejected', message)).toBe(message)
    expect(providerMessage('temporary', message)).toBeUndefined()
    expect(providerMessage('rejected', null)).toBeUndefined()
    expect(invoiceNotice(invoice({ status: 'FAILED', lastError: { code: 'rejected', message } }))?.detail).toBe(message)
    expect(invoiceNotice(failedWith('TAX_MISMATCH'))?.detail).toBeUndefined()
  })

  it('has a text for a send whose result was never known', () => {
    expect(errorKey('SEND_UNCONFIRMED')).toBe('errors.SEND_UNCONFIRMED')
  })
})

describe('why the PDF did not open (S14)', () => {
  it.each(['generating', 'unavailable', 'provider', 'error'])('has words for %s', (code) => {
    const notice = pdfNotice(code)
    for (const catalog of [en, es, pt]) {
      expect(typeof lookup(catalog, notice!.titleKey)).toBe('string')
      expect(typeof lookup(catalog, notice!.bodyKey)).toBe('string')
    }
  })

  it('ignores anything else in the address', () => {
    expect(pdfNotice('<script>')).toBeNull()
    expect(pdfNotice(['generating'])).toBeNull()
    expect(pdfNotice(undefined)).toBeNull()
  })
})
