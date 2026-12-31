import type { InvoiceAttemptItem, InvoiceActions, InvoiceDetail, InvoiceListItem } from '@/domains/invoicing/types/dashboard'

/** Every `key` here is relative to the `Dashboard.invoicing` messages. */

const BADGE_CLASS = {
  PENDING: 'bg-text-main/10 text-text-main',
  PROCESSING: 'bg-blue-500/10 text-blue-400',
  DRAFT_CREATED: 'bg-blue-500/10 text-blue-400',
  RETRYING: 'bg-amber-500/10 text-amber-400',
  ISSUED: 'bg-emerald-500/10 text-emerald-400',
  FAILED: 'bg-red-500/10 text-red-400',
  CREDIT_NOTE_REQUIRED: 'bg-amber-500/10 text-amber-400',
  UNCONFIRMED: 'bg-amber-500/10 text-amber-400',
} as const

const UNCONFIRMED_CODE = 'FINALIZE_UNCONFIRMED'

export const isUnconfirmed = ({ status, lastError }: Pick<InvoiceListItem, 'status' | 'lastError'>): boolean =>
  status !== 'ISSUED' && status !== 'CREDIT_NOTE_REQUIRED' && lastError?.code === UNCONFIRMED_CODE

export function statusBadge(invoice: Pick<InvoiceListItem, 'status' | 'lastError'>) {
  const status = isUnconfirmed(invoice) ? 'UNCONFIRMED' : invoice.status
  return { labelKey: `status.${status}`, className: BADGE_CLASS[status] }
}

export function deliveryIssue({ status, pdfStatus, emailStatus }: Pick<InvoiceListItem, 'status' | 'pdfStatus' | 'emailStatus'>) {
  if (status !== 'ISSUED') return null
  if (pdfStatus === 'FAILED') return 'delivery.pdf'
  return emailStatus === 'FAILED' ? 'delivery.email' : null
}

export type InvoiceAction = 'issue' | 'retry' | 'resend'
export type InvoiceOption = InvoiceAction | 'pdf' | 'download' | 'open' | 'booking'

export function invoiceOptions(actions: InvoiceActions): InvoiceOption[] {
  const offered: Record<InvoiceOption, boolean> = {
    pdf: actions.pdf,
    download: actions.pdf,
    open: actions.open,
    issue: actions.issue,
    retry: actions.retry,
    resend: actions.resend,
    booking: true,
  }
  return (Object.keys(offered) as InvoiceOption[]).filter((option) => offered[option])
}

/** What is pending comes before looking at the document. */
export function primaryOption(actions: InvoiceActions): InvoiceOption | null {
  return (['issue', 'retry', 'resend', 'pdf'] as const).find((option) => actions[option]) ?? null
}

/** Codes of the issuing worker, the cancellation service, the delivery service and InvoiceXpress. */
export const ERROR_CODES = [
  'CREDIT_NOTE_REQUIRED',
  'FINALIZE_UNCONFIRMED',
  'BOOKING_NOT_PAID',
  'BOOKING_CANCELLED',
  'SETTINGS_OWNER',
  'SETTINGS_INCOMPLETE',
  'AMOUNT_CHANGED',
  'DOCUMENT_VOID',
  'DOCUMENT_TYPE',
  'SERIES_MISMATCH',
  'SERIES_REMOVED',
  'TOTAL_MISMATCH',
  'TAX_MISMATCH',
  'CLIENT_MISMATCH',
  'DATE_NOT_UPDATED',
  'DATE_CHANGED',
  'NOT_CONFIRMED',
  'ATTEMPTS_EXHAUSTED',
  'INTERNAL',
  'not_configured',
  'unauthorized',
  'rejected',
  'temporary',
  'unknown_outcome',
  'PDF_TIMEOUT',
  'SEND_UNCONFIRMED_EXPIRED',
  'SENDER_NOT_VERIFIED',
  'NOT_CONFIGURED',
  'RATE_LIMITED',
  'TIMEOUT',
  'UNREACHABLE',
  'REJECTED',
  'PROVIDER_ERROR',
  'INTERRUPTED',
  'UNKNOWN',
  'SEND_UNCONFIRMED',
] as const

const KNOWN: ReadonlySet<string> = new Set(ERROR_CODES)

export const errorKey = (code: string | null | undefined): string =>
  code && KNOWN.has(code) ? `errors.${code}` : 'errors.generic'

export interface InvoiceNoticeContent {
  tone: 'danger' | 'warning' | 'info'
  titleKey: string
  bodyKey: string
  /** What InvoiceXpress answered, as stored */
  detail?: string
}

const notice = (tone: InvoiceNoticeContent['tone'], title: string, bodyKey: string): InvoiceNoticeContent => ({
  tone,
  titleKey: `notice.${title}`,
  bodyKey,
})

/** The provider's answer explains a refused request; other stored messages only repeat the code. */
export const providerMessage = (code: string | null | undefined, message: string | null | undefined) =>
  code === 'rejected' && message ? message : undefined

const PDF_FAILURES = ['generating', 'unavailable', 'provider', 'error']

/** `reason` comes from the address the PDF route redirects to. */
export function pdfNotice(reason: string | string[] | undefined): InvoiceNoticeContent | null {
  if (typeof reason !== 'string' || !PDF_FAILURES.includes(reason)) return null
  return { tone: 'warning', titleKey: 'pdf.title', bodyKey: `pdf.${reason}` }
}

/** What happened and what the host should do, or null when there is nothing to do. */
export function invoiceNotice(invoice: InvoiceDetail): InvoiceNoticeContent | null {
  const { status, lastError } = invoice
  if (status === 'CREDIT_NOTE_REQUIRED') return notice('warning', 'creditTitle', errorKey('CREDIT_NOTE_REQUIRED'))
  if (isUnconfirmed(invoice)) return notice('warning', 'unconfirmedTitle', errorKey(UNCONFIRMED_CODE))
  const said = providerMessage(lastError?.code, lastError?.message)
  if (status === 'FAILED') return { ...notice('danger', 'failedTitle', errorKey(lastError?.code)), detail: said }
  if (status === 'RETRYING') return { ...notice('warning', 'retryingTitle', errorKey(lastError?.code)), detail: said }
  if (status === 'PENDING') {
    return invoice.actions.issue
      ? notice('info', 'waitingTitle', 'notice.waiting')
      : notice('info', 'queuedTitle', 'notice.queued')
  }
  if (status === 'PROCESSING' || status === 'DRAFT_CREATED') return notice('info', 'processingTitle', 'notice.processing')
  if (!deliveryIssue(invoice)) return null
  const failed = invoice.attempts.items.find(
    (item) =>
      (item.step === 'SEND_EMAIL' || item.step === 'FETCH_PDF') &&
      item.outcome !== 'SUCCESS' &&
      !isNote(item.errorCode),
  )
  return {
    ...notice('warning', 'deliveryTitle', errorKey(failed?.errorCode)),
    detail: providerMessage(failed?.errorCode, failed?.message),
  }
}

/** Rows the services log to remember something, not because it failed. */
const NOTES: ReadonlySet<string> = new Set(['DELIVERY_REQUESTED', 'SETTINGS_REFRESH', 'PDF_GENERATING', 'SEND_UNCONFIRMED'])
const isNote = (code: string | null): code is string => code !== null && NOTES.has(code)

export function attemptLabel({ step, outcome, errorCode }: Pick<InvoiceAttemptItem, 'step' | 'outcome' | 'errorCode'>) {
  return {
    stepKey: `history.steps.${step}`,
    resultKey: isNote(errorCode) ? `history.notes.${errorCode}` : `history.outcomes.${outcome}`,
  }
}
