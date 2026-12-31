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
import { EMAIL_TIMEOUT_MS, isEmailConfigured, sendInvoiceToGuest } from '@/domains/notification/services/emailService'
import { createNotification } from '@/domains/notification/services/notificationService'
import { isSenderConfigFailure, type SendFailureReason } from '@/domains/notification/lib/sendFailure'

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
/** A send blocked for this long by the configuration, or by a refusal that looks like it, is given up. */
const BLOCKED_LIMIT_MS = 7 * 24 * 60 * MINUTE_MS
/** A PDF still being generated after this long is given up. */
const PDF_GENERATION_LIMIT_MS = 24 * 60 * MINUTE_MS
/** PDF link, download and send, each at its timeout. */
const LONGEST_JOB_MS = REQUEST_TIMEOUT_MS + PDF_TIMEOUT_MS + EMAIL_TIMEOUT_MS
/** Recorded on the first answer that the PDF is not ready: the wait is counted from it. */
const GENERATING = 'PDF_GENERATING'
/** Logged when the host asks for a new delivery: what happened before no longer counts. */
const REQUESTED = 'DELIVERY_REQUESTED'
/** The send results `isSenderConfigFailure` accepts, as stored. */
const CONFIG_FAILURES: SendFailureReason[] = ['SENDER_NOT_VERIFIED', 'NOT_CONFIGURED']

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
  client: Prisma.TransactionClient = db,
): Promise<string> {
  const { id } = await client.invoiceAttempt.create({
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

/** Runs on the transaction that changes the state, so a notice is neither lost nor repeated. */
async function notify(tx: Prisma.TransactionClient, job: Job, title: string, message: string): Promise<void> {
  await createNotification(
    { type: NotificationType.SYSTEM, title, message, data: { bookingId: job.bookingId, invoiceId: job.id } },
    tx,
  )
}

const notifyFailure = (tx: Prisma.TransactionClient, job: Job, reason: string) =>
  notify(tx, job, 'Fatura não enviada', `A fatura ${job.documentNumber} de ${job.customerName} não foi enviada: ${reason}`)

/** Rows logged after the host last asked for a new delivery. */
async function sinceRequest(job: Job): Promise<{ createdAt?: { gt: Date } }> {
  const request = await db.invoiceAttempt.findFirst({
    where: { invoiceId: job.id, errorCode: REQUESTED },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  })
  return request ? { createdAt: { gt: request.createdAt } } : {}
}

/** Saves a step that is given up, its log row and the notice together. */
async function giveUp(
  job: Job,
  data: Prisma.InvoiceUpdateManyMutationInput,
  step: InvoiceAttemptStep,
  now: Date,
  failure: Failure,
  reason: string,
): Promise<JobResult> {
  return db.$transaction(async (tx) => {
    if (!(await writeLocked(job, { ...data, lockedAt: null }, tx))) return 'skipped'
    await record(job, step, PERMANENT_ERROR, now, failure, tx)
    await notifyFailure(tx, job, reason)
    return 'failed'
  })
}

const PDF_UNAVAILABLE = 'não foi possível obter o PDF.'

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
  if (attempts >= MAX_ATTEMPTS) {
    const data = { pdfAttempts: attempts, pdfStatus: InvoicePdfStatus.FAILED }
    return giveUp(job, data, FETCH_PDF, now, failure, PDF_UNAVAILABLE)
  }
  const owned = await writeLocked(job, { pdfAttempts: attempts, lockedAt: null, nextAttemptAt: retryAt(attempts, now) })
  if (!owned) return 'skipped'
  await record(job, FETCH_PDF, RETRYABLE_ERROR, now, failure)
  return 'retrying'
}

/** The PDF is still being generated: ask again, up to the limit. */
async function waitForPdf(job: Job, now: Date): Promise<JobResult> {
  const since = await db.invoiceAttempt.findFirst({
    where: { invoiceId: job.id, step: FETCH_PDF, errorCode: GENERATING, ...(await sinceRequest(job)) },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  })
  // An answer is no error: the attempt counted before the step is given back
  const counted = { pdfAttempts: job.pdfAttempts }
  if (since && now.getTime() - since.createdAt.getTime() >= PDF_GENERATION_LIMIT_MS) {
    const failure = { code: 'PDF_TIMEOUT', message: 'InvoiceXpress did not finish generating the PDF' }
    const data = { ...counted, pdfStatus: InvoicePdfStatus.FAILED }
    return giveUp(job, data, FETCH_PDF, now, failure, 'o PDF não ficou disponível em 24 horas.')
  }
  const owned = await writeLocked(job, {
    ...counted,
    lockedAt: null,
    nextAttemptAt: new Date(now.getTime() + PDF_WAIT_MS),
  })
  if (!owned) return 'skipped'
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
      AND: [{ createdAt: { lte: new Date(now.getTime() - RESEND_KEY_MS) } }, await sinceRequest(job)],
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

const SEND_FAILURES: Partial<Record<SendFailureReason, string>> = {
  SENDER_NOT_VERIFIED: 'The sender or the recipient was refused by Resend',
  NOT_CONFIGURED: 'Email sending is not configured',
  RATE_LIMITED: 'Resend rate limit reached',
  REJECTED: 'Resend refused the email',
}

async function send(job: Job, pdf: Uint8Array, now: Date): Promise<JobResult> {
  const booking = await db.booking.findUniqueOrThrow({
    where: { id: job.bookingId },
    // Neither is written after the booking is created, so a retry builds the same email
    select: { guestLocale: true, confirmationCode: true },
  })
  const attempts = job.emailAttempts + 1
  // The claim and the record of the send are saved together, before anything leaves
  const attemptId = await db.$transaction(async (tx) => {
    const owned = await writeLocked(
      job,
      { pdfStatus: InvoicePdfStatus.READY, pdfAttempts: job.pdfAttempts, emailAttempts: attempts },
      tx,
    )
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
      guestName: job.customerName,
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
  return isSenderConfigFailure(reason)
    ? settleBlocked(job, attemptId, reason, now)
    : settleRefusal(job, attemptId, reason, attempts, now)
}

const attemptResult = (outcome: InvoiceAttemptOutcome, reason: SendFailureReason) => ({
  outcome,
  errorCode: reason,
  message: SEND_FAILURES[reason] ?? 'Resend did not confirm the email',
})

/** A send that failed for this invoice: it counts, up to the cap. */
async function settleRefusal(
  job: Job,
  attemptId: string,
  reason: SendFailureReason,
  attempts: number,
  now: Date,
): Promise<JobResult> {
  const failed = attempts >= MAX_ATTEMPTS
  return db.$transaction(async (tx) => {
    const outcome = failed ? PERMANENT_ERROR : RETRYABLE_ERROR
    await tx.invoiceAttempt.update({ where: { id: attemptId }, data: attemptResult(outcome, reason) })
    const owned = await writeLocked(
      job,
      {
        lockedAt: null,
        ...(failed ? { emailStatus: InvoiceEmailStatus.FAILED } : { nextAttemptAt: retryAt(attempts, now) }),
      },
      tx,
    )
    if (!owned) return 'skipped'
    if (!failed) return 'retrying'
    await notifyFailure(tx, job, 'o envio do email falhou.')
    return 'failed'
  })
}

const BLOCKED_TITLE = 'Envio de faturas bloqueado'
const BLOCKED_MESSAGE =
  'As faturas não estão a ser enviadas por email devido à configuração do envio. Verifique na Resend o domínio do remetente e as variáveis RESEND_API_KEY e RESEND_FROM_EMAIL. O envio é repetido automaticamente.'
const GIVEN_UP_REASON =
  'o envio está bloqueado há 7 dias. A causa é a configuração do envio (domínio do remetente na Resend, RESEND_API_KEY, RESEND_FROM_EMAIL) ou um endereço do hóspede que a Resend recusa. Depois de corrigir, pode reenviá-la no painel de faturação.'

/** When the blocked attempts since the last request were made, and since when without another result. */
async function blockedAttempts(job: Job, attemptId: string | null) {
  const rows = await db.invoiceAttempt.findMany({
    where: {
      invoiceId: job.id,
      step: SEND_EMAIL,
      errorCode: { not: REQUESTED },
      ...(attemptId && { id: { not: attemptId } }),
      ...(await sinceRequest(job)),
    },
    orderBy: { createdAt: 'asc' },
    select: { errorCode: true, createdAt: true },
  })
  const isBlocked = (code: string | null) => CONFIG_FAILURES.some((reason) => reason === code)
  const streak = rows.slice(rows.findLastIndex((row) => !isBlocked(row.errorCode)) + 1)
  return { count: rows.filter((row) => isBlocked(row.errorCode)).length, since: streak[0]?.createdAt }
}

/**
 * A send the sender's configuration stops, or a refusal Resend answers the same way. It spends no
 * attempt and waits longer each time; the host is told once, and once more when it is given up.
 * `attemptId` is null when nothing was sent.
 */
async function settleBlocked(
  job: Job,
  attemptId: string | null,
  reason: SendFailureReason,
  now: Date,
): Promise<JobResult> {
  const before = await blockedAttempts(job, attemptId)
  const failed = before.since !== undefined && now.getTime() - before.since.getTime() >= BLOCKED_LIMIT_MS
  const row = attemptResult(failed ? PERMANENT_ERROR : RETRYABLE_ERROR, reason)
  return db.$transaction(async (tx) => {
    const owned = await writeLocked(
      job,
      {
        lockedAt: null,
        emailAttempts: job.emailAttempts,
        ...(failed ? { emailStatus: InvoiceEmailStatus.FAILED } : { nextAttemptAt: retryAt(before.count + 1, now) }),
      },
      tx,
    )
    // The result of a send is logged even when the job was taken over
    if (attemptId) await tx.invoiceAttempt.update({ where: { id: attemptId }, data: row })
    else if (owned) await tx.invoiceAttempt.create({ data: { invoiceId: job.id, step: SEND_EMAIL, createdAt: now, ...row } })
    if (!owned) return 'skipped'
    if (before.count === 0) await notify(tx, job, BLOCKED_TITLE, BLOCKED_MESSAGE)
    if (!failed) return 'retrying'
    await notifyFailure(tx, job, GIVEN_UP_REASON)
    return 'failed'
  })
}

/** One claimed invoice. No provider or Resend call is made inside a database transaction. */
async function runJob(job: Job, now: Date): Promise<JobResult> {
  const exhausted = await sendingExhausted(job, now)
  if (exhausted) {
    const data = { emailStatus: InvoiceEmailStatus.FAILED }
    return giveUp(job, data, SEND_EMAIL, now, exhausted, 'confirme na Resend se o hóspede a recebeu antes de a reenviar.')
  }

  // Nothing can be sent, so the PDF is not fetched either
  if (!isEmailConfigured()) {
    const missing = process.env.RESEND_API_KEY ? 'RESEND_FROM_EMAIL' : 'RESEND_API_KEY'
    logError('invoiceDelivery', `Invoice email blocked: ${missing} is not set`, { invoiceId: job.id })
    return settleBlocked(job, null, 'NOT_CONFIGURED', now)
  }

  // Counted before the step, so a worker that keeps dying on it reaches the cap
  if (job.pdfAttempts >= MAX_ATTEMPTS) {
    const failure = { code: 'ATTEMPTS_EXHAUSTED', message: 'No PDF attempt is left' }
    return giveUp(job, { pdfStatus: InvoicePdfStatus.FAILED }, FETCH_PDF, now, failure, PDF_UNAVAILABLE)
  }
  if (!(await writeLocked(job, { pdfAttempts: job.pdfAttempts + 1 }))) return 'skipped'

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
 * The host's order to deliver an issued invoice whose PDF or email failed: it is queued again with
 * its attempts reset, and earlier waits and unanswered sends no longer count. This is an explicit
 * decision that may send a second email, when an earlier send did arrive without an answer. It
 * checks no permissions and calls nobody. False for any other state, also once the email was sent.
 */
export async function requestInvoiceDelivery(invoiceId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const now = new Date()
    const { count } = await tx.invoice.updateMany({
      where: {
        id: invoiceId,
        status: ISSUED,
        emailStatus: { not: InvoiceEmailStatus.SENT },
        OR: [{ pdfStatus: InvoicePdfStatus.FAILED }, { emailStatus: InvoiceEmailStatus.FAILED }],
      },
      data: {
        pdfStatus: InvoicePdfStatus.PENDING,
        emailStatus: InvoiceEmailStatus.PENDING,
        pdfAttempts: 0,
        emailAttempts: 0,
        nextAttemptAt: now,
        lockedAt: null,
      },
    })
    if (count === 0) return false
    await tx.invoiceAttempt.create({
      data: {
        invoiceId,
        step: SEND_EMAIL,
        outcome: RETRYABLE_ERROR,
        errorCode: REQUESTED,
        message: 'A new delivery was requested',
        createdAt: now,
      },
    })
    return true
  })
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

  for (const [index, { id }] of due.entries()) {
    if (Date.now() + LONGEST_JOB_MS > deadline) {
      counts.deferred = due.length - index
      break
    }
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
