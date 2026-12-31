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
import { includedVatCents } from '@/domains/invoicing/lib/netAmount'
import {
  createInvoiceReceiptDraft,
  finalizeInvoiceReceipt,
  getInvoiceReceipt,
  listSequences,
  REQUEST_TIMEOUT_MS,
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
/** How long a run may last; see the calculation in the cron route. */
export const RUN_BUDGET_MS = 110_000
/** The most provider calls one job makes (read, update, finalize, reread), each at its timeout. */
const LONGEST_JOB_MS = 4 * REQUEST_TIMEOUT_MS
const MAX_ERROR_LENGTH = 500
const FINAL_CONSUMER_TAX_NUMBER = '999999990'
const DOCUMENT_TYPE = 'InvoiceReceipt'
/** InvoiceXpress limit; the guest name fallback has none. */
const MAX_CLIENT_NAME_LENGTH = 100

const { PENDING, PROCESSING, DRAFT_CREATED, RETRYING, ISSUED, FAILED, CREDIT_NOTE_REQUIRED } = InvoiceStatus
const { PRECHECK, CREATE_DRAFT, READ_DOCUMENT, UPDATE_DRAFT, FINALIZE } = InvoiceAttemptStep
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
type Clock = () => Date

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

/** The provider has not shown a finalized document with a number: ask again later. */
class NotConfirmed extends Error {}

/** A finalize was asked for and nothing has proved that it did not happen. */
const UNCONFIRMED_CODE = 'FINALIZE_UNCONFIRMED'
/** A draft read this long after an accepted or unanswered finalize shows that it did not happen. */
const PROOF_AFTER_MS = 10 * 60 * 1000
/** Logged when the host asks to issue again: the current settings apply until a draft carries them. */
const SETTINGS_REFRESH = 'SETTINGS_REFRESH'

/** The day in Lisbon moved on between preparing the draft and finalizing it. */
class DayChanged extends Error {}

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

/** Whether an invoice may still be created or finalized for a booking. */
export const isBookingPayable = (booking: Pick<JobBooking, 'status' | 'paymentStatus'>): boolean =>
  booking.paymentStatus === PaymentStatus.PAID && booking.status !== BookingStatus.CANCELLED

function assertPaid(booking: JobBooking): void {
  if (!isBookingPayable(booking)) {
    throw new Refusal('BOOKING_NOT_PAID', 'The booking is not paid or was cancelled')
  }
}

/**
 * Whether the job may still be issued, judged from the database alone. Returns the booking and the
 * fiscal settings: those of the first create are kept, so a retry describes the same document,
 * unless the host asked to issue again.
 */
async function precheck(job: Job, refresh: boolean) {
  const booking = await findBooking(job.bookingId)
  assertPaid(booking)

  const settings = await db.invoicingSettings.findUnique({ where: { id: 1 } })
  if (!settings || settings.ownerId !== booking.property.ownerId) {
    throw new Refusal('SETTINGS_OWNER', 'The invoicing settings do not belong to the owner of the property')
  }
  const fiscal = refresh || job.vatRate === null ? settings : job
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

/** A document that could be ours at all, whatever its content. */
function assertUsable(document: InvoiceXpressDocument): void {
  if (document.status === 'canceled' || document.status === 'deleted') {
    throw new Refusal('DOCUMENT_VOID', `The InvoiceXpress document is ${document.status}`)
  }
  if (document.documentType !== null && document.documentType !== DOCUMENT_TYPE) {
    throw new Refusal('DOCUMENT_TYPE', 'The InvoiceXpress document is not an invoice-receipt')
  }
}

/** What must hold before a document is finalized or recorded as ours. */
function assertMatches(job: Job, document: InvoiceXpressDocument, vatRate: number): void {
  assertUsable(document)
  // A finalized document is recorded as it is; only a draft can still be kept out of the wrong series
  const wrongSeries = job.seriesId && document.sequenceId !== null && document.sequenceId !== Number(job.seriesId)
  if (document.status === 'draft' && wrongSeries) {
    throw new Refusal('SERIES_MISMATCH', 'The InvoiceXpress draft is not in the series of the settings')
  }
  if (document.totalCents !== job.totalCents) {
    throw new Refusal('TOTAL_MISMATCH', 'The InvoiceXpress total differs from the booking total')
  }
  const lines = invoiceLines(job)
  const taxes = lines.reduce((sum, { cents }) => sum + includedVatCents(cents, vatRate), 0)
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

/**
 * Saves the fiscal record. The booking row is locked first, so a cancellation either is seen here
 * or finds the invoice saved: the document then needs a credit note instead of being just issued.
 */
async function issue(job: Job, document: InvoiceXpressDocument, now: Date): Promise<void> {
  // ISSUED is immutable: never without the provider saying finalized and giving a number
  if (document.status !== 'finalized' || !document.sequenceNumber) throw new NotConfirmed()
  const seriesId = document.sequenceId === null ? job.seriesId : String(document.sequenceId)
  const data: Prisma.InvoiceUpdateManyMutationInput = {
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
  }
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${job.bookingId} FOR UPDATE`
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: job.bookingId },
      select: { status: true, paymentStatus: true },
    })
    const undone = booking.status === BookingStatus.CANCELLED || booking.paymentStatus === PaymentStatus.REFUNDED
    await writeLocked(job, { ...data, status: undone ? CREDIT_NOTE_REQUIRED : ISSUED }, tx)
    if (!undone) return
    await notify(
      tx,
      job,
      'Nota de crédito necessária',
      `A fatura ${document.sequenceNumber} de ${job.customerName} foi emitida, mas a reserva está cancelada ou reembolsada. Emita a nota de crédito no InvoiceXpress.`,
    )
  })
  // Only from another invoice: asking the account would delay the jobs behind this one
  if (seriesId && !data.seriesName) {
    await copySeriesName(seriesId).catch((error: unknown) =>
      logError('invoiceWorker series name', error, { invoiceId: job.id }),
    )
  }
}

/** Gives the unnamed invoices of a series the name another one has. False when none has it. */
async function copySeriesName(seriesId: string): Promise<boolean> {
  const named = await db.invoice.findFirst({
    where: { seriesId, seriesName: { not: null } },
    select: { seriesName: true },
  })
  if (!named?.seriesName) return false
  await db.invoice.updateMany({ where: { seriesId, seriesName: null }, data: { seriesName: named.seriesName } })
  return true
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
  if (error instanceof DayChanged) {
    const message = 'The day changed in Lisbon before the document could be finalized'
    return { code: 'DATE_CHANGED', message, httpStatus: null, permanent: false }
  }
  if (error instanceof NotConfirmed) {
    const message = 'InvoiceXpress has not confirmed a finalized document with a number'
    return { code: 'NOT_CONFIRMED', message, httpStatus: null, permanent: false }
  }
  return { code: 'INTERNAL', message: 'Unexpected internal error', httpStatus: null, permanent: false }
}

/** Runs on the transaction that changes the state, so a notice is neither lost nor repeated. */
async function notify(tx: Prisma.TransactionClient, job: Job, title: string, message: string): Promise<void> {
  await createNotification(
    { type: NotificationType.SYSTEM, title, message, data: { bookingId: job.bookingId, invoiceId: job.id } },
    tx,
  )
}

const notifyUnconfirmed = (tx: Prisma.TransactionClient, job: Job) =>
  notify(
    tx,
    job,
    'Fatura por confirmar',
    `Não foi possível confirmar se a fatura de ${job.customerName} foi emitida. Verifique no InvoiceXpress antes de emitir outra fatura.`,
  )

/** Past the cap with a finalize pending: the owner hears before a step that may kill the worker again. */
async function warnUnconfirmed(job: Job): Promise<void> {
  if (job.lastErrorCode === UNCONFIRMED_CODE) return
  await db.$transaction(async (tx) => {
    await writeLocked(job, { lastErrorCode: UNCONFIRMED_CODE }, tx)
    await notifyUnconfirmed(tx, job)
  })
  job.lastErrorCode = UNCONFIRMED_CODE
}

/**
 * Sends a failed step back to the queue, or gives the job up. A job whose finalize may have happened
 * is never given up: it keeps reading, and the owner is told once that the outcome is unknown, at the
 * first permanent error or when the attempts run out.
 */
async function settleError(job: Job, step: InvoiceAttemptStep, error: unknown, clock: Clock): Promise<JobResult> {
  const { permanent, ...safe } = describe(error)
  if (safe.code === 'INTERNAL') logError('invoiceWorker', error, { invoiceId: job.id, step })
  await record(job, step, permanent ? PERMANENT_ERROR : RETRYABLE_ERROR, safe)

  const exhausted = job.attempts >= MAX_ATTEMPTS
  const pending = job.finalizeRequestedAt !== null
  const failed = !pending && (permanent || exhausted)
  const unconfirmed = pending && (permanent || exhausted)
  // The stored code is what says the owner already heard, so later errors do not replace it
  const heard = job.lastErrorCode === UNCONFIRMED_CODE
  const delay =
    permanent || exhausted ? MAX_BACKOFF_MS : Math.min(BACKOFF_MS * 2 ** (job.attempts - 1), MAX_BACKOFF_MS)
  await db.$transaction(async (tx) => {
    await writeLocked(
      job,
      {
        status: failed ? FAILED : RETRYING,
        lockedAt: null,
        ...(!failed && { nextAttemptAt: new Date(clock().getTime() + delay) }),
        lastErrorCode: !failed && (unconfirmed || heard) ? UNCONFIRMED_CODE : safe.code,
        lastErrorMessage: safe.message,
      },
      tx,
    )
    if (failed) {
      const message = `Não foi possível emitir a fatura de ${job.customerName}: ${safe.message}.`
      await notify(tx, job, 'Fatura não emitida', message)
    } else if (unconfirmed && !heard) {
      await notifyUnconfirmed(tx, job)
    }
  })
  return failed ? 'failed' : 'retrying'
}

/**
 * A finalize that was refused is disproved by any read that does not show it finalized. One that was
 * accepted or unanswered may still be on its way: a draft read only disproves it after a while.
 */
async function clearFinalizeRequest(
  job: Job,
  document: InvoiceXpressDocument,
  { now, refused = false }: { now: Date; refused?: boolean },
): Promise<void> {
  if (!job.finalizeRequestedAt || document.status === 'finalized') return
  const early = now.getTime() - job.finalizeRequestedAt.getTime() < PROOF_AFTER_MS
  if (document.status === 'draft' && early && !refused) return
  // With the doubt gone, a later unconfirmed finalize is news again
  const data = { finalizeRequestedAt: null, ...(job.lastErrorCode === UNCONFIRMED_CODE && { lastErrorCode: null }) }
  await writeLocked(job, data)
  Object.assign(job, data)
}

/** A create that surely made nothing: the settings it froze would only hold back a corrected retry. */
async function releaseFiscalSettings(job: Job, error: unknown): Promise<void> {
  if (!(error instanceof InvoiceXpressError) || error.kind === 'unknown_outcome') return
  await writeLocked(job, { vatRate: null, exemptionCode: null, seriesId: null, seriesName: null })
}

/**
 * A draft cannot be taken out of a series: no value that clears it is documented. So one still in a
 * series the settings dropped is refused, and any other is free of it.
 */
async function leaveSeries(job: Job, document: InvoiceXpressDocument, removed: string): Promise<void> {
  if (document.sequenceId === Number(removed)) {
    const message = 'The draft is in a series the settings no longer name: choose a series in the settings and retry'
    throw new Refusal('SERIES_REMOVED', message)
  }
  const none = { seriesId: null, seriesName: null }
  await writeLocked(job, none)
  Object.assign(job, none)
}

/** Whether the host asked to issue again and no draft update has applied the settings since. */
async function refreshRequested(job: Job): Promise<boolean> {
  const last = await db.invoiceAttempt.findFirst({
    where: { invoiceId: job.id, step: UPDATE_DRAFT, OR: [{ errorCode: SETTINGS_REFRESH }, { outcome: SUCCESS }] },
    orderBy: { createdAt: 'desc' },
    select: { errorCode: true },
  })
  return last?.errorCode === SETTINGS_REFRESH
}

/**
 * Brings a draft to today's date and, after a manual retry, to the current settings. The whole
 * document is written with the documented PUT. Never called for a finalized one.
 */
async function updateDraft(
  job: Job,
  documentId: number,
  refresh: boolean,
  clock: Clock,
): Promise<InvoiceXpressDocument> {
  const update = newDocument(job, await findBooking(job.bookingId), job, clock())
  // An omitted exemption would keep the old one: M00 clears it
  if (refresh && Number(job.vatRate) !== 0) update.taxExemption = 'M00'
  await writeLocked(job, { status: DRAFT_CREATED })
  const document = await updateInvoiceReceiptDraft(documentId, update)
  assertMatches(job, document, Number(job.vatRate))
  if (document.date !== update.date) {
    throw new Refusal('DATE_NOT_UPDATED', 'InvoiceXpress kept the old date of the draft')
  }
  await record(job, UPDATE_DRAFT)
  return document
}

/** One claimed job. No InvoiceXpress call is made inside a database transaction. */
async function runJob(job: Job, clock: Clock): Promise<JobResult> {
  let step: InvoiceAttemptStep = PRECHECK
  // Set while a create runs that is the first one able to have made a document
  let firstCreate = false
  try {
    // Claimed past the cap: its worker kept dying, on this step or a later one
    if (job.attempts > MAX_ATTEMPTS) {
      if (!job.finalizeRequestedAt) throw new Refusal('ATTEMPTS_EXHAUSTED', 'No attempt is left')
      await warnUnconfirmed(job)
    }

    let document: InvoiceXpressDocument | null = null
    if (job.providerDocumentId) {
      step = READ_DOCUMENT
      document = await getInvoiceReceipt(Number(job.providerDocumentId))
      await record(job, step)
      await clearFinalizeRequest(job, document, { now: clock() })
      // Too soon to tell: nothing is created, updated or finalized meanwhile
      if (job.finalizeRequestedAt && document.status === 'draft') throw new NotConfirmed()
    }

    // An already finalized document exists whatever the booking says now: it is only recorded
    let refresh = false
    if (document?.status !== 'finalized') {
      step = PRECHECK
      // Past the cap nothing more is created or finalized
      if (job.attempts > MAX_ATTEMPTS) throw new Refusal('ATTEMPTS_EXHAUSTED', 'No attempt is left')
      refresh = await refreshRequested(job)
      const { booking, fiscal } = await precheck(job, refresh)
      await record(job, step)
      // The series sent before and no longer named: kept on the job until a draft is shown not to be in it
      const removed = refresh && !fiscal.seriesId ? job.seriesId : null
      const { vatRate, exemptionCode } = fiscal
      const settled = removed ? { vatRate, exemptionCode } : fiscal
      if (!document) {
        step = CREATE_DRAFT
        // Settings already frozen mean an earlier create may have been applied
        firstCreate = job.vatRate === null
        await writeLocked(job, settled)
        Object.assign(job, settled)
        document = await createInvoiceReceiptDraft(newDocument(job, booking, fiscal, clock()))
        firstCreate = false
        await record(job, step)
        await writeLocked(job, {
          status: DRAFT_CREATED,
          providerDocumentId: String(document.id),
          providerDocumentType: document.documentType,
        })
      } else if (refresh) {
        await writeLocked(job, settled)
        Object.assign(job, settled)
      }
      if (removed && document.status === 'draft') await leaveSeries(job, document, removed)
    }

    assertUsable(document)
    // A draft that is about to be rewritten is judged on what comes back
    const rewrite = refresh && document.status === 'draft'
    if (!rewrite) assertMatches(job, document, Number(job.vatRate))

    if (document.status === 'draft') {
      step = PRECHECK
      assertPaid(await findBooking(job.bookingId))
      // The document date is the issue date, and a series may refuse an earlier one
      if (rewrite || document.date !== lisbonDay(clock())) {
        step = UPDATE_DRAFT
        document = await updateDraft(job, document.id, refresh, clock)
        step = PRECHECK
        assertPaid(await findBooking(job.bookingId))
      }
      const requested = clock()
      if (document.date !== lisbonDay(requested)) throw new DayChanged()
      // A worker that lost its lock must not finalize either
      await writeLocked(job, { status: DRAFT_CREATED, finalizeRequestedAt: requested })
      job.finalizeRequestedAt = requested
      step = FINALIZE
      document = await finalize(job, document.id, clock)
    }

    await issue(job, document, clock())
    return 'issued'
  } catch (error) {
    if (error instanceof LostLock) return 'lost'
    try {
      if (firstCreate) await releaseFiscalSettings(job, error)
      return await settleError(job, step, error, clock)
    } catch (settleFailure) {
      if (settleFailure instanceof LostLock) return 'lost'
      throw settleFailure
    }
  }
}

/** Asks to finalize, and reads the document whenever the answer alone does not settle it. */
async function finalize(job: Job, documentId: number, clock: Clock): Promise<InvoiceXpressDocument> {
  let document: InvoiceXpressDocument
  try {
    document = await finalizeInvoiceReceipt(documentId)
  } catch (error) {
    if (!(error instanceof InvoiceXpressError) || error.kind !== 'rejected') throw error
    // It may be refused because the document is already finalized
    const current = await getInvoiceReceipt(documentId)
    await record(job, READ_DOCUMENT)
    await clearFinalizeRequest(job, current, { now: clock(), refused: true })
    if (current.status !== 'finalized') throw error
    await record(job, FINALIZE, PERMANENT_ERROR, describe(error))
    return current
  }
  await record(job, FINALIZE)
  if (document.status === 'finalized' && document.sequenceNumber) return document
  const current = await getInvoiceReceipt(documentId)
  await record(job, READ_DOCUMENT)
  await clearFinalizeRequest(job, current, { now: clock() })
  return current
}

/**
 * The host's order to issue: releases a waiting job, queues a failed one again, or brings a retrying
 * one forward, both with their attempts reset. A pending finalize stays on record, and the current
 * fiscal settings apply to whatever is not finalized. A booking that is not payable is refused,
 * unless a finalize is pending: that job only reads. It checks no permissions and never calls
 * InvoiceXpress: the worker does. False for any other state. Safe to call concurrently.
 */
export async function requestInvoiceIssue(invoiceId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const now = new Date()
    const found = await tx.invoice.findUnique({ where: { id: invoiceId }, select: { bookingId: true } })
    if (!found) return false
    // Booking first, as cancellations lock: one is either seen here or finds the job queued
    await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${found.bookingId} FOR UPDATE`
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: found.bookingId },
      select: { status: true, paymentStatus: true },
    })
    const allowed = isBookingPayable(booking) ? {} : { finalizeRequestedAt: { not: null } }
    const revived = await tx.invoice.updateMany({
      where: { id: invoiceId, status: FAILED, ...allowed },
      data: {
        status: PENDING,
        attempts: 0,
        nextAttemptAt: now,
        releasedAt: now,
        lockedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
      },
    })
    const queued =
      revived.count > 0
        ? revived
        : // Past the cap it would only read and give up, so the attempts start over too
          await tx.invoice.updateMany({
            where: { id: invoiceId, status: RETRYING, ...allowed },
            data: { attempts: 0, nextAttemptAt: now },
          })
    if (queued.count > 0) {
      await tx.invoiceAttempt.create({
        data: {
          invoiceId,
          step: UPDATE_DRAFT,
          outcome: RETRYABLE_ERROR,
          errorCode: SETTINGS_REFRESH,
          message: 'Issue requested again: the current settings apply',
        },
      })
      return true
    }
    const released = await tx.invoice.updateMany({
      where: { id: invoiceId, status: PENDING, releasedAt: null, ...allowed },
      data: { releasedAt: now, nextAttemptAt: now },
    })
    return released.count > 0
  })
}

/**
 * The provider's answers give a series by id only. Names the issued invoices of a series the settings
 * did not name (the account's default), asking the account at most once for all of them. Meant to run
 * after a run's work: it is skipped unless one request timeout is left before `deadline` (epoch ms),
 * and ends within it. A failure only leaves names out, for a later run.
 */
export async function nameIssuedSeries({ deadline }: { deadline: number }): Promise<void> {
  try {
    const unnamed = await db.invoice.findMany({
      where: { seriesId: { not: null }, seriesName: null, documentNumber: { not: null } },
      distinct: ['seriesId'],
      select: { seriesId: true },
    })
    const unknown: string[] = []
    for (const { seriesId } of unnamed) {
      if (seriesId && !(await copySeriesName(seriesId))) unknown.push(seriesId)
    }
    if (!unknown.length || Date.now() + REQUEST_TIMEOUT_MS > deadline) return
    const account = await listSequences({ totalTimeoutMs: REQUEST_TIMEOUT_MS })
    for (const seriesId of unknown) {
      const seriesName = account.find((sequence) => String(sequence.id) === seriesId)?.name
      if (seriesName) await db.invoice.updateMany({ where: { seriesId, seriesName: null }, data: { seriesName } })
    }
  } catch (error) {
    logError('invoiceWorker series name', error)
  }
}

/**
 * Issues due invoices, a bounded batch within a time budget. Safe to run concurrently with itself:
 * each job is claimed by one worker. No job is started that could outlive `deadline` (epoch ms).
 */
export async function processInvoiceJobs({
  bookingIds,
  clock = () => new Date(),
  deadline = Date.now() + RUN_BUDGET_MS,
  limit = BATCH_SIZE,
}: { bookingIds?: string[]; clock?: Clock; deadline?: number; limit?: number } = {}): Promise<InvoiceRunCounts> {
  const counts: InvoiceRunCounts = { issued: 0, retrying: 0, failed: 0 }
  const due = await db.invoice.findMany({
    where: { ...claimable(clock()), ...(bookingIds && { bookingId: { in: bookingIds } }) },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
    select: { id: true },
  })

  for (const [index, { id }] of due.entries()) {
    if (Date.now() + LONGEST_JOB_MS > deadline) {
      counts.deferred = due.length - index
      break
    }
    try {
      const job = await claim(id, clock())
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
