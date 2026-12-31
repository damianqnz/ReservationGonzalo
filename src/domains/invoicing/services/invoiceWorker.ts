import {
  BookingStatus,
  InvoiceAttemptOutcome,
  InvoiceAttemptStep,
  InvoiceStatus,
  NotificationType,
  PaymentStatus,
  type Invoice,
  type Prisma,
} from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { todayIn } from '@/domains/calendar/lib/calendarDays'
import { getInvoiceAmounts } from '@/domains/invoicing/lib/invoiceAmounts'
import {
  createInvoiceReceiptDraft,
  finalizeInvoiceReceipt,
  getInvoiceReceipt,
  updateInvoiceReceiptDraft,
  type InvoiceXpressDocument,
  type NewInvoiceReceipt,
} from '@/domains/invoicing/lib/invoicexpress/client'
import { InvoiceXpressError, type InvoiceXpressErrorKind } from '@/domains/invoicing/lib/invoicexpress/errors'
import { normalizeTaxNumber } from '@/domains/invoicing/lib/taxNumber'
import type { InvoiceRunCounts } from '@/domains/invoicing/types'
import { createNotification } from '@/domains/notification/services/notificationService'

/** Longer than any run of one job, so a lock only expires once its worker is gone. */
export const LOCK_MS = 5 * 60 * 1000
export const MAX_ATTEMPTS = 8
const BACKOFF_MS = 5 * 60 * 1000
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000
const BATCH_SIZE = 10
/** No job is started after this, so a run usually ends inside the route's maxDuration. */
const BUDGET_MS = 30_000
const MAX_ERROR_LENGTH = 500
const FINAL_CONSUMER_TAX_NUMBER = '999999990'
const DOCUMENT_TYPE = 'InvoiceReceipt'
/** InvoiceXpress limit; the guest name fallback has none. */
const MAX_CLIENT_NAME_LENGTH = 100

const { PENDING, PROCESSING, DRAFT_CREATED, RETRYING, ISSUED, FAILED } = InvoiceStatus
const { PRECHECK, CREATE_DRAFT, READ_DOCUMENT, FINALIZE } = InvoiceAttemptStep
const { SUCCESS, RETRYABLE_ERROR, PERMANENT_ERROR } = InvoiceAttemptOutcome

/** Client failures that trying again cannot fix. Every other one goes back to the queue. */
const PERMANENT_KINDS: ReadonlySet<InvoiceXpressErrorKind> = new Set(['rejected', 'unauthorized', 'not_configured'])

const BOOKING_SELECT = {
  status: true,
  paymentStatus: true,
  confirmationCode: true,
  checkIn: true,
  checkOut: true,
  totalPrice: true,
  cleaningFee: true,
  securityDeposit: true,
  discountAmount: true,
  property: { select: { title: true, ownerId: true } },
} satisfies Prisma.BookingSelect

type JobBooking = Prisma.BookingGetPayload<{ select: typeof BOOKING_SELECT }>

/** A job as claimed: `lockedAt` is the lock every later write is conditional on. */
type Job = Invoice & { lockedAt: Date }

type JobResult = 'issued' | 'retrying' | 'failed' | 'lost'

/** A reason of our own not to issue; trying again cannot fix it. */
class Refusal extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

/** The lock expired and another worker took the job: this one writes nothing more. */
class LostLock extends Error {}

/** Released jobs that are due, plus those whose worker died holding the lock. */
function claimable(now: Date): Prisma.InvoiceWhereInput {
  return {
    releasedAt: { not: null },
    nextAttemptAt: { lte: now },
    OR: [
      { status: { in: [PENDING, RETRYING] } },
      { status: { in: [PROCESSING, DRAFT_CREATED] }, lockedAt: { lt: new Date(now.getTime() - LOCK_MS) } },
    ],
  }
}

/** Atomic: of two workers only one finds the job still claimable. */
async function claim(id: string, now: Date): Promise<Job | null> {
  const { count } = await db.invoice.updateMany({
    where: { id, ...claimable(now) },
    data: { status: PROCESSING, lockedAt: now, attempts: { increment: 1 } },
  })
  if (count === 0) return null
  const job = await db.invoice.findUniqueOrThrow({ where: { id } })
  return { ...job, lockedAt: now }
}

async function writeLocked(
  job: Job,
  data: Prisma.InvoiceUpdateManyMutationInput,
  client: Prisma.TransactionClient = db,
): Promise<void> {
  const { count } = await client.invoice.updateMany({ where: { id: job.id, lockedAt: job.lockedAt }, data })
  if (count === 0) throw new LostLock()
}

async function record(
  job: Job,
  step: InvoiceAttemptStep,
  outcome: InvoiceAttemptOutcome = SUCCESS,
  error?: { code: string; message: string; httpStatus: number | null },
): Promise<void> {
  await db.invoiceAttempt.create({
    data: {
      invoiceId: job.id,
      step,
      outcome,
      errorCode: error?.code,
      message: error?.message,
      httpStatus: error?.httpStatus,
    },
  })
}

const findBooking = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, select: BOOKING_SELECT })

function assertPaid(booking: JobBooking): void {
  if (booking.paymentStatus !== PaymentStatus.PAID || booking.status === BookingStatus.CANCELLED) {
    throw new Refusal('BOOKING_NOT_PAID', 'The booking is not paid or was cancelled')
  }
}

/**
 * Whether the job may still be issued, judged from the database alone. Returns the booking and the
 * fiscal settings: those of the first create are kept, so a retry describes the same document.
 */
async function precheck(job: Job) {
  const booking = await findBooking(job.bookingId)
  assertPaid(booking)

  const settings = await db.invoicingSettings.findUnique({ where: { id: 1 } })
  if (!settings || settings.ownerId !== booking.property.ownerId) {
    throw new Refusal('SETTINGS_OWNER', 'The invoicing settings do not belong to the owner of the property')
  }
  const fiscal = job.vatRate === null ? settings : job
  const { vatRate, exemptionCode, seriesId, seriesName } = fiscal
  if (vatRate === null || (Number(vatRate) === 0 && !exemptionCode)) {
    throw new Refusal('SETTINGS_INCOMPLETE', 'Set the VAT rate, and the exemption code when the rate is 0')
  }

  const amounts = getInvoiceAmounts(booking)
  if (!amounts.invoiceable || amounts.totalCents !== job.totalCents) {
    throw new Refusal('AMOUNT_CHANGED', 'The amounts of the booking changed after the invoice was requested')
  }
  return { booking, fiscal: { vatRate, exemptionCode, seriesId, seriesName } }
}

const invoiceLines = (job: Job) =>
  [
    { name: 'Alojamento', cents: job.accommodationCents },
    { name: 'Taxa de limpeza', cents: job.cleaningFeeCents },
  ].filter((line) => line.cents > 0)

/** InvoiceXpress takes country names; the booking stores ISO codes. */
function countryName(country: string | null): string | undefined {
  if (!country) return undefined
  if (!/^[a-z]{2}$/i.test(country)) return country
  return new Intl.DisplayNames(['en'], { type: 'region' }).of(country.toUpperCase())
}

const lisbonDay = (date: Date) => todayIn('Europe/Lisbon', date)

function newDocument(
  job: Job,
  booking: JobBooking,
  fiscal: Pick<Job, 'vatRate' | 'exemptionCode' | 'seriesId'>,
  now: Date,
): NewInvoiceReceipt {
  const day = (date: Date) => date.toISOString().slice(0, 10)
  const description = `${booking.property.title} · ${day(booking.checkIn)} – ${day(booking.checkOut)} · ${booking.confirmationCode}`
  return {
    proprietaryUid: job.idempotencyKey,
    date: lisbonDay(now),
    sequenceId: fiscal.seriesId ? Number(fiscal.seriesId) : undefined,
    taxExemption: Number(fiscal.vatRate) === 0 ? (fiscal.exemptionCode ?? undefined) : undefined,
    client: {
      name: job.customerName.slice(0, MAX_CLIENT_NAME_LENGTH),
      code: job.bookingId,
      email: job.customerEmail,
      fiscalId: job.customerTaxNumber ?? undefined,
      address: job.customerAddress ?? undefined,
      postalCode: job.customerPostalCode ?? undefined,
      city: job.customerCity ?? undefined,
      country: countryName(job.customerCountry),
    },
    items: invoiceLines(job).map((line) => ({
      name: line.name,
      description,
      unitPriceCents: line.cents,
      // Always explicit: the account's default tax must never apply
      tax: { value: Number(fiscal.vatRate) },
    })),
  }
}

/** What must hold before a document is finalized or recorded as ours. */
function assertMatches(job: Job, document: InvoiceXpressDocument, vatRate: number): void {
  if (document.status === 'canceled' || document.status === 'deleted') {
    throw new Refusal('DOCUMENT_VOID', `The InvoiceXpress document is ${document.status}`)
  }
  if (document.documentType !== null && document.documentType !== DOCUMENT_TYPE) {
    throw new Refusal('DOCUMENT_TYPE', 'The InvoiceXpress document is not an invoice-receipt')
  }
  if (document.totalCents !== job.totalCents) {
    throw new Refusal('TOTAL_MISMATCH', 'The InvoiceXpress total differs from the booking total')
  }
  const lines = invoiceLines(job)
  const taxes = lines.reduce((sum, { cents }) => sum + cents - Math.round(cents / (1 + vatRate / 100)), 0)
  // One cent of rounding per line
  if (Math.abs(document.taxesCents - taxes) > lines.length) {
    throw new Refusal('TAX_MISMATCH', 'The InvoiceXpress taxes do not match the VAT rate of the settings')
  }
  // The provider may have matched an existing client by name
  const given = normalizeTaxNumber(document.clientTaxNumber ?? '')
  const expected = normalizeTaxNumber(job.customerTaxNumber ?? '')
  if (given !== expected && !(expected === '' && given === FINAL_CONSUMER_TAX_NUMBER)) {
    throw new Refusal('CLIENT_MISMATCH', 'The InvoiceXpress client tax number differs from the invoice data')
  }
}

async function issue(job: Job, document: InvoiceXpressDocument, now: Date): Promise<void> {
  const seriesId = document.sequenceId === null ? job.seriesId : String(document.sequenceId)
  await writeLocked(job, {
    status: ISSUED,
    lockedAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    documentNumber: document.sequenceNumber,
    atcud: document.atcud,
    seriesId,
    seriesName: seriesId === job.seriesId ? job.seriesName : null,
    permalink: document.permalink,
    ...(document.documentType && { providerDocumentType: document.documentType }),
    // Finalized on an earlier day, the provider gives no time: the document date is what we know
    issuedAt: lisbonDay(now) === document.date ? now : new Date(document.date),
  })
}

function describe(error: unknown) {
  if (error instanceof Refusal) {
    return { code: error.code, message: error.message, httpStatus: null, permanent: true }
  }
  if (error instanceof InvoiceXpressError) {
    return {
      code: error.kind,
      message: [error.message, ...error.providerMessages].join('; ').slice(0, MAX_ERROR_LENGTH),
      httpStatus: error.status,
      permanent: PERMANENT_KINDS.has(error.kind),
    }
  }
  return { code: 'INTERNAL', message: 'Unexpected internal error', httpStatus: null, permanent: false }
}

async function notifyFailure(job: Job, message: string): Promise<void> {
  try {
    await createNotification({
      type: NotificationType.SYSTEM,
      title: 'Fatura não emitida',
      message: `Não foi possível emitir a fatura de ${job.customerName}: ${message}.`,
      data: { bookingId: job.bookingId, invoiceId: job.id },
    })
  } catch (error) {
    logError('invoiceWorker notify', error, { invoiceId: job.id })
  }
}

/** Sends a failed step back to the queue, or gives the job up. */
async function settleError(job: Job, step: InvoiceAttemptStep, error: unknown, now: Date): Promise<JobResult> {
  const { permanent, ...safe } = describe(error)
  if (safe.code === 'INTERNAL') logError('invoiceWorker', error, { invoiceId: job.id, step })
  await record(job, step, permanent ? PERMANENT_ERROR : RETRYABLE_ERROR, safe)

  const failed = permanent || job.attempts >= MAX_ATTEMPTS
  const delay = Math.min(BACKOFF_MS * 2 ** (job.attempts - 1), MAX_BACKOFF_MS)
  await writeLocked(job, {
    status: failed ? FAILED : RETRYING,
    lockedAt: null,
    ...(!failed && { nextAttemptAt: new Date(now.getTime() + delay) }),
    lastErrorCode: safe.code,
    lastErrorMessage: safe.message,
    // A refused create made nothing: a later one takes the settings of that moment
    ...(permanent &&
      step === CREATE_DRAFT &&
      error instanceof InvoiceXpressError && { vatRate: null, exemptionCode: null, seriesId: null, seriesName: null }),
  })
  if (!failed) return 'retrying'
  await notifyFailure(job, safe.message)
  return 'failed'
}

/** One claimed job. No InvoiceXpress call is made inside a database transaction. */
async function runJob(job: Job, now: Date): Promise<JobResult> {
  let step: InvoiceAttemptStep = PRECHECK
  try {
    let document: InvoiceXpressDocument | null = null
    if (job.providerDocumentId) {
      step = READ_DOCUMENT
      document = await getInvoiceReceipt(Number(job.providerDocumentId))
      await record(job, step)
    }

    // An already finalized document exists whatever the booking says now: it is only recorded
    if (document?.status !== 'finalized') {
      step = PRECHECK
      const { booking, fiscal } = await precheck(job)
      await record(job, step)
      if (!document) {
        step = CREATE_DRAFT
        await writeLocked(job, fiscal)
        Object.assign(job, fiscal)
        document = await createInvoiceReceiptDraft(newDocument(job, booking, fiscal, now))
        await record(job, step)
        await writeLocked(job, {
          status: DRAFT_CREATED,
          providerDocumentId: String(document.id),
          providerDocumentType: document.documentType,
        })
      }
    }

    const vatRate = Number(job.vatRate)
    assertMatches(job, document, vatRate)

    if (document.status === 'draft') {
      // The document date is the issue date, and a series may refuse an earlier one
      if (document.date !== lisbonDay(now)) {
        step = FINALIZE
        const update = newDocument(job, await findBooking(job.bookingId), job, now)
        await writeLocked(job, { status: DRAFT_CREATED })
        document = await updateInvoiceReceiptDraft(document.id, update)
        assertMatches(job, document, vatRate)
        if (document.date !== update.date) {
          throw new Refusal('DATE_NOT_UPDATED', 'InvoiceXpress kept the old date of the draft')
        }
        await record(job, step, SUCCESS, { code: 'DATE_UPDATED', message: 'Draft moved to the issue date', httpStatus: null })
      }
      step = PRECHECK
      assertPaid(await findBooking(job.bookingId))
      // A worker that lost its lock must not finalize either
      await writeLocked(job, { status: DRAFT_CREATED })
      step = FINALIZE
      document = await finalizeInvoiceReceipt(document.id)
      await record(job, step)
      // ISSUED is immutable, so never saved without a number
      if (!document.sequenceNumber) {
        step = READ_DOCUMENT
        document = await getInvoiceReceipt(document.id)
      }
    }

    await issue(job, document, now)
    return 'issued'
  } catch (error) {
    if (error instanceof LostLock) return 'lost'
    try {
      return await settleError(job, step, error, now)
    } catch (settleFailure) {
      if (settleFailure instanceof LostLock) return 'lost'
      throw settleFailure
    }
  }
}

/**
 * Issues due invoices, a bounded batch within a time budget. Safe to run concurrently with itself:
 * each job is claimed by one worker. `now` is the clock of the run.
 */
export async function processInvoiceJobs({
  bookingIds,
  now,
  deadline = Date.now() + BUDGET_MS,
  limit = BATCH_SIZE,
}: { bookingIds?: string[]; now?: Date; deadline?: number; limit?: number } = {}): Promise<InvoiceRunCounts> {
  const counts: InvoiceRunCounts = { issued: 0, retrying: 0, failed: 0 }
  const due = await db.invoice.findMany({
    where: { ...claimable(now ?? new Date()), ...(bookingIds && { bookingId: { in: bookingIds } }) },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
    select: { id: true },
  })

  for (const { id } of due) {
    if (Date.now() >= deadline) break
    try {
      const clock = now ?? new Date()
      const job = await claim(id, clock)
      if (!job) continue
      const result = await runJob(job, clock)
      if (result !== 'lost') counts[result]++
    } catch (error) {
      // The lock stays: the job is taken again once it expires
      counts.failed++
      logError('invoiceWorker', error, { invoiceId: id })
    }
  }
  return counts
}
