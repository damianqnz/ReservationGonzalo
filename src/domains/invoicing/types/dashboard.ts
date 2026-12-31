import type {
  InvoiceAttemptOutcome,
  InvoiceAttemptStep,
  InvoiceEmailStatus,
  InvoicePdfStatus,
  InvoiceStatus,
} from '@/generated/prisma/client'

/** What the invoice dashboard receives. Dates are ISO strings, stay days are YYYY-MM-DD. */

export interface InvoiceActions {
  issue: boolean
  retry: boolean
  resend: boolean
  pdf: boolean
  /** "Open in InvoiceXpress" */
  open: boolean
}

export interface InvoiceListItem {
  id: string
  status: InvoiceStatus
  documentNumber: string | null
  pdfStatus: InvoicePdfStatus
  emailStatus: InvoiceEmailStatus
  customerName: string
  bookingId: string
  bookingCode: string
  checkIn: string
  checkOut: string
  propertyTitle: string
  totalCents: number
  /** Without VAT; null while the rate is unknown */
  netCents: number | null
  currency: string
  issuedAt: string | null
  createdAt: string
  series: { id: string; name: string | null } | null
  lastError: { code: string; message: string | null } | null
  actions: InvoiceActions
}

export interface InvoiceList {
  invoices: InvoiceListItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  /** Over every invoice the caller can see, whatever the filters */
  statusCounts: Record<InvoiceStatus, number>
  series: { id: string; name: string | null }[]
}

export interface InvoiceAttemptItem {
  id: string
  createdAt: string
  step: InvoiceAttemptStep
  outcome: InvoiceAttemptOutcome
  httpStatus: number | null
  errorCode: string | null
  message: string | null
}

export interface InvoiceDetail extends InvoiceListItem {
  customer: {
    name: string
    email: string
    taxNumber: string | null
    address: string | null
    postalCode: string | null
    city: string | null
    country: string | null
  }
  amounts: {
    accommodationCents: number
    cleaningFeeCents: number
    totalCents: number
    currency: string
    vatRate: number | null
    exemptionCode: string | null
  }
  atcud: string | null
  attempts: { items: InvoiceAttemptItem[]; total: number; page: number; pageSize: number; totalPages: number }
}

export interface InvoiceErrorItem extends InvoiceAttemptItem {
  invoiceId: string
  documentNumber: string | null
  customerName: string
  bookingId: string
  bookingCode: string
}

export interface InvoiceErrorList {
  errors: InvoiceErrorItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

/** Why InvoiceXpress could not be used */
export type InvoicingAccountError = 'NOT_CONFIGURED' | 'UNAUTHORIZED' | 'UNREACHABLE'

export interface InvoicingSettingsData {
  /** Only for an ADMIN */
  ownerId?: string
  autoIssue: boolean
  vatRate: number | null
  exemptionCode: string | null
  seriesId: string | null
  seriesName: string | null
  lastConnectionCheckAt: string | null
  lastConnectionCheckOk: boolean | null
}

export interface InvoicingOwner {
  id: string
  name: string | null
  email: string
}

export interface InvoicingSettingsSaved {
  apiKeyConfigured: boolean
  settings: InvoicingSettingsData | null
}

export interface InvoicingSettingsView extends InvoicingSettingsSaved {
  options: {
    series: { id: string; name: string; isDefault: boolean }[]
    vatRates: { value: number; name: string | null; region: string | null }[]
    error: InvoicingAccountError | null
  }
}

export interface InvoicingConnectionCheck {
  connected: boolean
  reason: InvoicingAccountError | null
  checkedAt: string
}
