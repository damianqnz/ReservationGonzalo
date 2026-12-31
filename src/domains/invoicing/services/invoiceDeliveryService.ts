import {
  InvoiceAttemptOutcome,
  InvoiceAttemptStep,
  InvoiceEmailStatus,
  InvoicePdfStatus,
  InvoiceStatus,
  NotificationType,
  type Invoice,
  type Prisma,
} from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import {
  downloadPdf,
  getInvoiceReceiptPdf,
  PDF_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
} from '@/domains/invoicing/lib/invoicexpress/client'
import { InvoiceXpressError } from '@/domains/invoicing/lib/invoicexpress/errors'
import { LOCK_MS, MAX_ATTEMPTS, RUN_BUDGET_MS } from '@/domains/invoicing/services/invoiceWorker'
import type { InvoiceDeliveryCounts, InvoicePdf } from '@/domains/invoicing/types'
import { EMAIL_TIMEOUT_MS, sendInvoiceToGuest } from '@/domains/notification/services/emailService'
import { createNotification } from '@/domains/notification/services/notificationService'
import type { SendFailureReason } from '@/domains/notification/lib/sendFailure'

// PDF and guest email of issued invoices. Writes only the delivery columns, `lockedAt` and
// `nextAttemptAt`; the issuing worker never claims an ISSUED job, so the two cannot meet.

const MINUTE_MS = 60_000
/** Wait before asking again for a PDF that is being generated. */
const PDF_WAIT_MS = MINUTE_MS
const BACKOFF_MS = 5 * MINUTE_MS
const MAX_BACKOFF_MS = 6 * 60 * MINUTE_MS
/** Resend keeps idempotency keys for 24 hours; the hour left over is margin. */
const RESEND_KEY_MS = 23 * 60 * MINUTE_MS
const BATCH_SIZE = 10
/** A PDF still being generated after this long is given up. */
const PDF_GENERATION_LIMIT_MS = 24 * 60 * MINUTE_MS
/** PDF link, download and send, each at its timeout. */
const LONGEST_JOB_MS = REQUEST_TIMEOUT_MS + PDF_TIMEOUT_MS + EMAIL_TIMEOUT_MS
/** Recorded on the first answer that the PDF is not ready: the wait is counted from it. */
const GENERATING = 'PDF_GENERATING'

const { ISSUED, CREDIT_NOTE_REQUIRED } = InvoiceStatus
const { FETCH_PDF, SEND_EMAIL } = InvoiceAttemptStep
const { SUCCESS, RETRYABLE_ERROR, PERMANENT_ERROR } = InvoiceAttemptOutcome

/** Recorded before sending: it stays when the process dies before knowing the result. */
const UNCONFIRMED = 'SEND_UNCONFIRMED'
/** Results after which Resend may have accepted the email. */
const MAYBE_SENT = [UNCONFIRMED, 'TIMEOUT', 'UNKNOWN', 'UNREACHABLE', 'PROVIDER_ERROR']

/** A job as claimed: `lockedAt` is the lock every later write is conditional on. */
type Job = Invoice & { lockedAt: Date }

type JobResult = keyof InvoiceDeliveryCounts | 'skipped'

interface Failure {
  code: string
  message: string
  httpStatus?: number | null
}

export function invoiceFileName(documentNumber: string): string {
  const safe = documentNumber.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return safe ? `fatura-${safe}.pdf` : 'fatura.pdf'
}

async function fetchPdf(providerDocumentId: string): Promise<Uint8Array | null> {
  const link = await getInvoiceReceiptPdf(Number(providerDocumentId))
  return link.status === 'ready' ? downloadPdf(link.url) : null
}

/**
 * The PDF of an issued invoice, read from InvoiceXpress on every call and stored nowhere.
 * It checks no permissions: the caller must already have checked that the user owns the invoice.
 *
 * @throws {InvoiceXpressError} When the provider or the download fails.
 */
export async function getInvoicePdf(invoiceId: string): Promise<InvoicePdf> {
  const invoice = await db.invoice.findUnique({
    where: { id: invoiceId },
    select: { status: true, providerDocumentId: true, documentNumber: true },
  })
  const wasIssued = invoice?.status === ISSUED || invoice?.status === CREDIT_NOTE_REQUIRED
  if (!wasIssued || !invoice.providerDocumentId || !invoice.documentNumber) return { status: 'unavailable' }
  const bytes = await fetchPdf(invoice.providerDocumentId)
  return bytes
    ? { status: 'ready', bytes, fileName: invoiceFileName(invoice.documentNumber) }
    : { status: 'generating' }
}

function claimable(now: Date): Prisma.InvoiceWhereInput {
  return {
    status: ISSUED,
    emailStatus: InvoiceEmailStatus.PENDING,
    pdfStatus: { not: InvoicePdfStatus.FAILED },
    providerDocumentId: { not: null },
    documentNumber: { not: null },
    nextAttemptAt: { lte: now },
    OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - LOCK_MS) } }],
  }
}

/** Atomic: of two runs only one finds the invoice still claimable. */
async function claim(id: string, now: Date): Promise<Job | null> {
  const { count } = await db.invoice.updateMany({ where: { id, ...claimable(now) }, data: { lockedAt: now } })
  if (count === 0) return null
  const job = await db.invoice.findUniqueOrThrow({ where: { id } })
  return { ...job, lockedAt: now }
}

/** False when another run took the job over, or it stopped being ISSUED: write nothing more. */
async function writeLocked(
  job: Job,
  data: Prisma.InvoiceUpdateManyMutationInput,
  client: Prisma.TransactionClient = db,
): Promise<boolean> {
  const { count } = await client.invoice.updateMany({
    where: { id: job.id, lockedAt: job.lockedAt, status: ISSUED },
    data,
  })
  return count === 1
}

const release = (job: Job) =>
  db.invoice.updateMany({ where: { id: job.id, lockedAt: job.lockedAt }, data: { lockedAt: null } })

async function record(
  job: Job,
  step: InvoiceAttemptStep,
  outcome: InvoiceAttemptOutcome,
  now: Date,
  failure?: Failure,
): Promise<string> {
  const { id } = await db.invoiceAttempt.create({
    data: {
      invoiceId: job.id,
      step,
      outcome,
      errorCode: failure?.code,
      message: failure?.message,
      httpStatus: failure?.httpStatus,
      createdAt: now,
    },
    select: { id: true },
  })
  return id
}

const retryAt = (attempts: number, now: Date) =>
  new Date(now.getTime() + Math.min(BACKOFF_MS * 2 ** (attempts - 1), MAX_BACKOFF_MS))

async function notifyFailure(job: Job, reason: string): Promise<void> {
  try {
    await createNotification({
      type: NotificationType.SYSTEM,
      title: 'Fatura não enviada',
      message: `A fatura ${job.documentNumber} de ${job.customerName} não foi enviada: ${reason}`,
      data: { bookingId: job.bookingId, invoiceId: job.id },
    })
  } catch (error) {
    logError('invoiceDelivery notify', error, { invoiceId: job.id })
  }
}

/** Never the provider's message: it can carry the address of the file. */
function describePdfError(error: unknown): Failure {
  if (error instanceof InvoiceXpressError) {
    return { code: error.kind, message: 'The PDF could not be fetched from InvoiceXpress', httpStatus: error.status }
  }
  return { code: 'INTERNAL', message: 'Unexpected internal error' }
}

async function settlePdfError(job: Job, error: unknown, now: Date): Promise<JobResult> {
  const failure = describePdfError(error)
  if (failure.code === 'INTERNAL') logError('invoiceDelivery pdf', error, { invoiceId: job.id })
  const attempts = job.pdfAttempts + 1
  const failed = attempts >= MAX_ATTEMPTS
  const owned = await writeLocked(job, {
    pdfAttempts: attempts,
    lockedAt: null,
    ...(failed ? { pdfStatus: InvoicePdfStatus.FAILED } : { nextAttemptAt: retryAt(attempts, now) }),
  })
  if (!owned) return 'skipped'
  await record(job, FETCH_PDF, failed ? PERMANENT_ERROR : RETRYABLE_ERROR, now, failure)
  if (!failed) return 'retrying'
  await notifyFailure(job, 'não foi possível obter o PDF.')
  return 'failed'
}

/** The PDF is still being generated: ask again, up to the limit. */
async function waitForPdf(job: Job, now: Date): Promise<JobResult> {
  const since = await db.invoiceAttempt.findFirst({
    where: { invoiceId: job.id, step: FETCH_PDF, errorCode: GENERATING },
    select: { createdAt: true },
  })
  const failed = since !== null && now.getTime() - since.createdAt.getTime() >= PDF_GENERATION_LIMIT_MS
  const owned = await writeLocked(job, {
    lockedAt: null,
    ...(failed ? { pdfStatus: InvoicePdfStatus.FAILED } : { nextAttemptAt: new Date(now.getTime() + PDF_WAIT_MS) }),
  })
  if (!owned) return 'skipped'
  if (failed) {
    const failure = { code: 'PDF_TIMEOUT', message: 'InvoiceXpress did not finish generating the PDF' }
    await record(job, FETCH_PDF, PERMANENT_ERROR, now, failure)
    await notifyFailure(job, 'o PDF não ficou disponível em 24 horas.')
    return 'failed'
  }
  if (!since) {
    const failure = { code: GENERATING, message: 'InvoiceXpress is still generating the PDF' }
    await record(job, FETCH_PDF, RETRYABLE_ERROR, now, failure)
  }
  return 'waiting'
}

/** Why no further send is safe or allowed, or null. */
async function sendingExhausted(job: Job, now: Date): Promise<Failure | null> {
  const forgotten = await db.invoiceAttempt.count({
    where: {
      invoiceId: job.id,
      step: SEND_EMAIL,
      errorCode: { in: MAYBE_SENT },
      createdAt: { lte: new Date(now.getTime() - RESEND_KEY_MS) },
    },
  })
  if (forgotten) {
    return {
      code: 'SEND_UNCONFIRMED_EXPIRED',
      message: 'The email may have been sent. It is not sent again, as that could duplicate it',
    }
  }
  if (job.emailAttempts < MAX_ATTEMPTS) return null
  return { code: 'ATTEMPTS_EXHAUSTED', message: 'No send attempt is left' }
}

async function giveUpSending(job: Job, failure: Failure, now: Date): Promise<JobResult> {
  const owned = await writeLocked(job, { emailStatus: InvoiceEmailStatus.FAILED, lockedAt: null })
  if (!owned) return 'skipped'
  await record(job, SEND_EMAIL, PERMANENT_ERROR, now, failure)
  await notifyFailure(job, 'confirme na Resend se o hóspede a recebeu antes de a reenviar.')
  return 'failed'
}

const SEND_FAILURES: Partial<Record<SendFailureReason, string>> = {
  SENDER_NOT_VERIFIED: 'The sender or the recipient was refused by Resend',
  NOT_CONFIGURED: 'Email sending is not configured',
  RATE_LIMITED: 'Resend rate limit reached',
  REJECTED: 'Resend refused the email',
}

async function send(job: Job, pdf: Uint8Array, now: Date): Promise<JobResult> {
  const booking = await db.booking.findUniqueOrThrow({
    where: { id: job.bookingId },
    select: { guestName: true, guestLocale: true, confirmationCode: true },
  })
  const attempts = job.emailAttempts + 1
  // The claim and the record of the send are saved together, before anything leaves
  const attemptId = await db.$transaction(async (tx) => {
    const owned = await writeLocked(job, { pdfStatus: InvoicePdfStatus.READY, emailAttempts: attempts }, tx)
    if (!owned) return null
    const row = await tx.invoiceAttempt.create({
      data: {
        invoiceId: job.id,
        step: SEND_EMAIL,
        outcome: RETRYABLE_ERROR,
        errorCode: UNCONFIRMED,
        message: 'The send was started and its result is not known',
        createdAt: now,
      },
      select: { id: true },
    })
    return row.id
  })
  if (!attemptId) return 'skipped'

  const documentNumber = job.documentNumber ?? ''
  const result = await sendInvoiceToGuest(
    {
      guestEmail: job.customerEmail,
      guestName: booking.guestName,
      guestLocale: booking.guestLocale,
      confirmationCode: booking.confirmationCode,
      invoiceNumber: documentNumber,
      fileName: invoiceFileName(documentNumber),
      pdf,
    },
    `invoice-email/${job.id}`,
  )

  if (result.success) {
    await db.$transaction([
      db.invoiceAttempt.update({
        where: { id: attemptId },
        data: { outcome: SUCCESS, errorCode: null, message: null },
      }),
      // Not conditional on the lock: the email is out whoever holds the job now
      db.invoice.update({
        where: { id: job.id },
        data: { emailStatus: InvoiceEmailStatus.SENT, emailSentAt: now, lockedAt: null },
      }),
    ])
    return 'sent'
  }

  const reason = result.reason ?? 'UNKNOWN'
  const failed = attempts >= MAX_ATTEMPTS
  await db.invoiceAttempt.update({
    where: { id: attemptId },
    data: {
      outcome: failed ? PERMANENT_ERROR : RETRYABLE_ERROR,
      errorCode: reason,
      message: SEND_FAILURES[reason] ?? 'Resend did not confirm the email',
    },
  })
  const owned = await writeLocked(job, {
    lockedAt: null,
    ...(failed ? { emailStatus: InvoiceEmailStatus.FAILED } : { nextAttemptAt: retryAt(attempts, now) }),
  })
  if (!owned) return 'skipped'
  if (!failed) return 'retrying'
  await notifyFailure(job, 'o envio do email falhou.')
  return 'failed'
}

/** One claimed invoice. No provider or Resend call is made inside a database transaction. */
async function runJob(job: Job, now: Date): Promise<JobResult> {
  const exhausted = await sendingExhausted(job, now)
  if (exhausted) return giveUpSending(job, exhausted, now)

  let pdf: Uint8Array | null
  try {
    pdf = await fetchPdf(job.providerDocumentId ?? '')
  } catch (error) {
    return settlePdfError(job, error, now)
  }
  if (!pdf) return waitForPdf(job, now)
  await record(job, FETCH_PDF, SUCCESS, now)
  const result = await send(job, pdf, now)
  // Still held when the invoice stopped being ISSUED meanwhile
  if (result === 'skipped') await release(job)
  return result
}

/**
 * Emails the PDF of issued invoices to their guests, a bounded batch within a time budget. Safe to
 * run concurrently with itself. It changes no fiscal status or field. `now` is the clock of the run.
 */
export async function processInvoiceDeliveries({
  bookingIds,
  now,
  deadline = Date.now() + RUN_BUDGET_MS,
  limit = BATCH_SIZE,
}: { bookingIds?: string[]; now?: Date; deadline?: number; limit?: number } = {}): Promise<InvoiceDeliveryCounts> {
  const counts: InvoiceDeliveryCounts = { sent: 0, waiting: 0, retrying: 0, failed: 0 }
  const due = await db.invoice.findMany({
    where: { ...claimable(now ?? new Date()), ...(bookingIds && { bookingId: { in: bookingIds } }) },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
    select: { id: true },
  })

  for (const { id } of due) {
    if (Date.now() + LONGEST_JOB_MS > deadline) break
    try {
      const clock = now ?? new Date()
      const job = await claim(id, clock)
      if (!job) continue
      const result = await runJob(job, clock)
      if (result !== 'skipped') counts[result]++
    } catch (error) {
      // The lock stays: the invoice is taken again once it expires
      counts.retrying++
      logError('invoiceDelivery', error, { invoiceId: id })
    }
  }
  return counts
}
