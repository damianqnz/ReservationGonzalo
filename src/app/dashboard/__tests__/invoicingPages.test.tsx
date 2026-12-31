import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '../../../../messages/en.json'
import type { InvoiceList, InvoiceListItem } from '@/domains/invoicing/types/dashboard'

function mockTranslator(namespace: string) {
  return (key: string, vars?: Record<string, unknown>) => {
    const value = `${namespace}.${key}`.split('.').reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      en,
    )
    if (typeof value !== 'string') return `MISSING ${namespace}.${key}`
    return value
      .replace(/\{(\w+), plural, =1 \{([^}]*)\} other \{([^}]*)\}\}/g, (_m, name: string, one: string, other: string) =>
        (Number(vars?.[name]) === 1 ? one : other).replace(/#/g, String(vars?.[name])),
      )
      .replace(/\{(\w+)\}/g, (match, name: string) => (vars && name in vars ? String(vars[name]) : match))
  }
}

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace = '') => mockTranslator(namespace),
}))
jest.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async (namespace = '') => mockTranslator(namespace),
}))
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
jest.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
  notFound: () => {
    throw new Error('not-found')
  },
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))
// The menu content is portalled and closed by default: render it in place
jest.mock('@radix-ui/react-dropdown-menu', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>
  return { Root: Pass, Trigger: Pass, Portal: Pass, Content: Pass, Item: Pass }
})
jest.mock('@/domains/invoicing/lib/dashboard/settingsStore', () => {
  const actual = jest.requireActual('@/domains/invoicing/lib/dashboard/settingsStore')
  return { ...actual, createSettingsStore: jest.fn(actual.createSettingsStore) }
})
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/domains/invoicing/services/invoiceQueryService', () => ({
  listInvoices: jest.fn(),
  getInvoice: jest.fn(),
  listInvoiceErrors: jest.fn(),
}))
jest.mock('@/domains/invoicing/services/invoicingSettingsService', () => ({
  getSavedInvoicingSettings: jest.fn(),
  listInvoicingOwners: jest.fn(),
}))

import { createSettingsStore } from '@/domains/invoicing/lib/dashboard/settingsStore'
import ErrorsPage, { generateMetadata as errorsMetadata } from '@/app/dashboard/facturacion/errores/page'
import SettingsPage, { generateMetadata as settingsMetadata } from '@/app/dashboard/facturacion/configuracion/page'
import { generateMetadata as detailMetadata } from '@/app/dashboard/facturacion/[id]/page'
import { generateMetadata as listMetadata } from '@/app/dashboard/facturacion/page'
import ListPage from '@/app/dashboard/facturacion/page'
import DetailPage from '@/app/dashboard/facturacion/[id]/page'

const { auth } = jest.requireMock('@/shared/lib/auth') as { auth: jest.Mock }
const service = jest.requireMock('@/domains/invoicing/services/invoiceQueryService') as {
  listInvoices: jest.Mock
  getInvoice: jest.Mock
}
const owner = { id: 'o1', role: 'OWNER' }

const item: InvoiceListItem = {
  id: 'i1', status: 'ISSUED', documentNumber: 'FR A/1', pdfStatus: 'READY', emailStatus: 'SENT',
  customerName: 'Ana Silva', bookingId: 'b1', bookingCode: 'RG-ABC123', checkIn: '2026-05-01', checkOut: '2026-05-04',
  propertyTitle: 'Casa Azul', totalCents: 30000, netCents: 28302, currency: 'EUR', issuedAt: '2026-05-05T10:00:00.000Z',
  createdAt: '2026-05-01T10:00:00.000Z', series: { id: '7', name: 'A' }, lastError: null,
  actions: { issue: false, retry: false, resend: false, pdf: true, open: true },
}
const list = (invoices: InvoiceListItem[], total = invoices.length): InvoiceList => ({
  invoices, total, page: 1, pageSize: 20, totalPages: 1, series: [],
  statusCounts: { PENDING: 0, PROCESSING: 0, DRAFT_CREATED: 0, RETRYING: 0, ISSUED: total, FAILED: 0, CREDIT_NOTE_REQUIRED: 0 },
})
const detail = {
  ...item,
  customer: { name: 'Ana Silva', email: 'ana@x.test', taxNumber: null, address: 'Rua A 1', postalCode: '1000-001', city: 'Lisboa', country: 'PT' },
  amounts: { accommodationCents: 27000, cleaningFeeCents: 3000, totalCents: 30000, currency: 'EUR', vatRate: 6, exemptionCode: null },
  atcud: 'ATC-1',
  attempts: { items: [], total: 0, page: 1, pageSize: 20, totalPages: 1 },
}

const listPage = async (searchParams: Record<string, string> = {}) =>
  renderToStaticMarkup(await ListPage({ searchParams: Promise.resolve(searchParams) }))
const detailPage = async (searchParams: Record<string, string> = {}, id = 'i1') =>
  renderToStaticMarkup(await DetailPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(searchParams) }))

beforeEach(() => {
  jest.clearAllMocks()
  auth.mockResolvedValue({ user: owner })
  service.listInvoices.mockResolvedValue(list([item]))
  service.getInvoice.mockResolvedValue(detail)
})

describe('who sees the invoicing pages (S14)', () => {
  it.each([
    ['nobody signed in', null],
    ['a role that owns nothing', { user: { id: 'g', role: 'GUEST' } }],
  ])('sends %s to the login and reads nothing', async (_name, session) => {
    auth.mockResolvedValue(session)
    await expect(listPage()).rejects.toThrow('redirect:/login')
    await expect(detailPage()).rejects.toThrow('redirect:/login')
    expect(service.listInvoices).not.toHaveBeenCalled()
    expect(service.getInvoice).not.toHaveBeenCalled()
  })

  it('asks for the caller’s invoices with the filters of the URL', async () => {
    await listPage({ status: 'FAILED', customer: 'ana', page: '2' })
    expect(service.listInvoices).toHaveBeenCalledWith(
      owner,
      { status: 'FAILED', customer: 'ana' },
      { page: 2, pageSize: 20, skip: 20 },
    )
  })

  it('answers not found for a missing, foreign or malformed invoice', async () => {
    service.getInvoice.mockResolvedValue(null)
    await expect(detailPage()).rejects.toThrow('not-found')
    service.getInvoice.mockClear()
    await expect(detailPage({}, '../x')).rejects.toThrow('not-found')
    expect(service.getInvoice).not.toHaveBeenCalled()
  })
})

describe('list page (S14, S16)', () => {
  it('shows the columns, both amounts, the links and the settings and error log', async () => {
    const html = await listPage({ status: 'ISSUED' })
    expect(html).not.toContain('MISSING')
    for (const text of ['Ana Silva', 'RG-ABC123', 'FR A/1', '€283.02', '€300.00', 'Issued']) expect(html).toContain(text)
    expect(html).toContain('href="/dashboard/facturacion/i1?list=status%3DISSUED"')
    expect(html).toContain('href="/dashboard/facturacion/configuracion"')
    expect(html).toContain('href="/dashboard/facturacion/errores"')
    expect(html).toContain('href="/api/dashboard/invoices/i1/pdf"')
    expect(html).toContain('href="/api/dashboard/invoices/i1/pdf?download=1"')
    expect(html).toContain('href="/api/dashboard/invoices/i1/open"')
    expect(html).toContain('href="/dashboard/reservations?search=RG-ABC123"')
  })

  it('links a draft without a number with words', async () => {
    service.listInvoices.mockResolvedValue(list([{ ...item, documentNumber: null, netCents: null, status: 'PENDING' }]))
    const html = await listPage()
    expect(html).toContain('Not issued yet')
    expect(html).toContain('href="/dashboard/facturacion/i1"')
  })

  it('tells no invoices yet apart from no results for the filters', async () => {
    service.listInvoices.mockResolvedValue(list([]))
    const first = await listPage()
    expect(first).toContain(en.Dashboard.invoicing.empty.title)
    expect(first).not.toContain(en.Dashboard.invoicing.empty.noResultsTitle)
    const filtered = await listPage({ status: 'FAILED' })
    expect(filtered).toContain(en.Dashboard.invoicing.empty.noResultsTitle)
    expect(filtered).toMatch(/<a[^>]*href="\/dashboard\/facturacion"[^>]*>Clear filters/)
  })
})

describe('detail page (S14, S16)', () => {
  it('draws the summary, returns to the filtered list and invents no issuer', async () => {
    const html = await detailPage({ list: 'status=ISSUED&page=2' })
    expect(html).not.toContain('MISSING')
    for (const text of ['Casa Azul', 'Final consumer', 'ana@x.test', 'Rua A 1', 'ATC-1', '€283.02', '€16.98', '€300.00', 'VAT (6%)']) {
      expect(html).toContain(text)
    }
    expect(html).toContain(en.Dashboard.invoicing.document.summaryOnly)
    expect(html).toContain('href="/dashboard/facturacion?status=ISSUED&amp;page=2"')
  })

  it('never follows a return address outside the list', async () => {
    const html = await detailPage({ list: 'https://evil.example' })
    expect(html).not.toContain('evil.example')
  })

  it('names the exemption instead of a rate at 0%', async () => {
    service.getInvoice.mockResolvedValue({
      ...detail, netCents: 30000, amounts: { ...detail.amounts, vatRate: 0, exemptionCode: 'M10' },
    })
    expect(await detailPage()).toContain('M10')
  })
})

const settingsService = jest.requireMock('@/domains/invoicing/services/invoicingSettingsService') as {
  getSavedInvoicingSettings: jest.Mock
  listInvoicingOwners: jest.Mock
}
const serviceErrors = service as typeof service & { listInvoiceErrors: jest.Mock }

const entry = {
  id: 'e1', createdAt: '2026-05-05T10:00:00.000Z', step: 'CREATE_DRAFT', outcome: 'PERMANENT_ERROR', httpStatus: 422,
  errorCode: 'rejected', message: 'Fiscal id is invalid', invoiceId: 'i1', documentNumber: null,
  customerName: 'Ana Silva', bookingId: 'b1', bookingCode: 'RG-ABC123',
}
const errorList = (errors: unknown[], total = errors.length) => ({ errors, total, page: 1, pageSize: 20, totalPages: 1 })
const errorsPage = async (searchParams: Record<string, string> = {}) =>
  renderToStaticMarkup(await ErrorsPage({ searchParams: Promise.resolve(searchParams) }))

const stored = {
  autoIssue: false, vatRate: 6, exemptionCode: null, seriesId: '7', seriesName: 'WEB',
  lastConnectionCheckAt: '2026-05-05T10:00:00.000Z', lastConnectionCheckOk: true,
}
const savedAs = (apiKeyConfigured: boolean, settings: unknown) => ({ ok: true, saved: { apiKeyConfigured, settings } })
const settingsPage = async () => renderToStaticMarkup(await SettingsPage())

describe('error log (S14)', () => {
  beforeEach(() => serviceErrors.listInvoiceErrors.mockResolvedValue(errorList([entry])))

  it('tells what failed, when, and where to go', async () => {
    const html = await errorsPage({ page: '2' })
    expect(html).not.toContain('MISSING')
    for (const text of ['Ana Silva', 'RG-ABC123', en.Dashboard.invoicing.errors.rejected, 'Fiscal id is invalid', 'rejected · HTTP 422', 'May 5, 2026']) {
      expect(html).toContain(text.replace(/'/g, '&#x27;'))
    }
    expect(html).toContain('href="/dashboard/facturacion/i1"')
    expect(html).toContain('href="/dashboard/reservations?search=RG-ABC123"')
    expect(serviceErrors.listInvoiceErrors).toHaveBeenCalledWith(owner, { page: 2, pageSize: 20, skip: 20 })
  })

  it('reads as good news when empty', async () => {
    serviceErrors.listInvoiceErrors.mockResolvedValue(errorList([]))
    expect(await errorsPage()).toContain(en.Dashboard.invoicing.errorLog.emptyTitle)
  })

  it('reads nothing for someone who may not', async () => {
    auth.mockResolvedValue(null)
    await expect(errorsPage()).rejects.toThrow('redirect:/login')
    expect(serviceErrors.listInvoiceErrors).not.toHaveBeenCalled()
  })
})

describe('settings page (S8, S11)', () => {
  beforeEach(() => {
    settingsService.getSavedInvoicingSettings.mockResolvedValue(savedAs(true, stored))
    settingsService.listInvoicingOwners.mockResolvedValue([])
    service.listInvoices.mockResolvedValue({ ...list([item]), statusCounts: { ...list([]).statusCounts, PENDING: 3 } })
  })

  it('shows the saved values at once, without asking InvoiceXpress', async () => {
    const html = await settingsPage()
    expect(html).not.toContain('MISSING')
    expect(html).toContain('WEB')
    expect(html).toContain('6%')
    expect(html).toMatch(/role="switch" aria-checked="false"/)
    expect(html).toContain('href="/dashboard/facturacion?status=PENDING"')
    expect(html).not.toContain('type="password"')
  })

  it.each([
    ['saving', en.Dashboard.invoicing.settings.saving],
    ['reloading', en.Dashboard.invoicing.settings.reloading],
  ] as const)('blocks every field and says so while %s', async (busy, text) => {
    const { createSettingsStore: create } = jest.requireActual<
      typeof import('@/domains/invoicing/lib/dashboard/settingsStore')
    >('@/domains/invoicing/lib/dashboard/settingsStore')
    jest.mocked(createSettingsStore).mockImplementationOnce((saved) => {
      const store = create(saved)
      const state = { ...store.getState(), busy }
      return { ...store, getState: () => state }
    })
    const html = await settingsPage()
    expect(html).toMatch(/<fieldset[^>]*disabled=""[^>]*aria-busy="true"/)
    expect(html).toContain(text)
  })

  it('leaves the fields open otherwise', async () => {
    const html = await settingsPage()
    expect(html).toContain('<fieldset')
    expect(html).not.toMatch(/<fieldset[^>]* disabled=""/)
  })

  it('says where the missing key goes and offers no field for it', async () => {
    settingsService.getSavedInvoicingSettings.mockResolvedValue(savedAs(false, null))
    const html = await settingsPage()
    expect(html).toContain('INVOICEXPRESS_API_KEY')
    expect(html).toMatch(/role="switch"[^>]*disabled=""/)
    expect(html).toContain(en.Dashboard.invoicing.settings.auto.missing.apiKey)
  })

  it('does not say whose the settings of another owner are', async () => {
    settingsService.getSavedInvoicingSettings.mockResolvedValue({ ok: false, reason: 'OTHER_OWNER' })
    const html = await settingsPage()
    expect(html).toContain(en.Dashboard.invoicing.settings.otherOwner.title)
    expect(html).not.toContain('role="switch"')
  })

  it('tells an ADMIN whose settings they are, or lets them choose', async () => {
    auth.mockResolvedValue({ user: { id: 'a1', role: 'ADMIN' } })
    settingsService.listInvoicingOwners.mockResolvedValue([{ id: 'o1', name: 'Gonzalo', email: 'g@x.test' }])
    settingsService.getSavedInvoicingSettings.mockResolvedValue(savedAs(true, { ...stored, ownerId: 'o1' }))
    expect(await settingsPage()).toContain('Gonzalo (g@x.test)')
    settingsService.getSavedInvoicingSettings.mockResolvedValue(savedAs(true, null))
    expect(await settingsPage()).toMatch(/<select[^>]*id="invoicing-owner"/)
  })
})

describe('detail, history and PDF failures (S14)', () => {
  it('pages the history by 10', async () => {
    await detailPage({ page: '2' })
    expect(service.getInvoice).toHaveBeenCalledWith(owner, 'i1', { page: 2, pageSize: 10, skip: 10 })
  })

  it('says why the PDF did not open', async () => {
    expect(await detailPage({ pdf: 'generating' })).toContain(en.Dashboard.invoicing.pdf.generating)
  })

  it('links the PDF without forcing a download of whatever comes back', async () => {
    expect(await listPage()).not.toMatch(/download=""/)
  })
})

describe('browser titles (S16)', () => {
  it('names each page', async () => {
    const titles = await Promise.all(
      [listMetadata, detailMetadata, errorsMetadata, settingsMetadata].map(async (metadata) => (await metadata()).title),
    )
    expect(new Set(titles).size).toBe(4)
    for (const title of titles) expect(title).not.toContain('MISSING')
  })
})
