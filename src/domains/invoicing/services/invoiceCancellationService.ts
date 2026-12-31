import {
  BookingStatus,
  InvoiceStatus,
  NotificationType,
  PaymentStatus,
  type Prisma,
} from '@/generated/prisma/client'
import { createNotification } from '@/domains/notification/services/notificationService'

const { PENDING, RETRYING, ISSUED, FAILED, CREDIT_NOTE_REQUIRED } = InvoiceStatus

/** A job stopped here. */
const CANCELLED_CODE = 'BOOKING_CANCELLED'
/** Jobs given up because of the booking: here, or by the worker when it found it unpaid. */
const STOPPED_CODES = [CANCELLED_CODE, 'BOOKING_NOT_PAID']

/**
 * Brings the invoice in line with its booking. Call it on the transaction that changed the booking's
 * status or payment, after that write: the worker locks the booking row before saving an issued
 * invoice, so one of the two always sees the other.
 *
 * - Paid and not cancelled: a job stopped because of the booking is queued again.
 * - Otherwise: a job that never reached the provider is stopped.
 * - Cancelled or refunded: an issued invoice needs a credit note, and the host is told once.
 *
 * A job in progress is left to the worker, and CREDIT_NOTE_REQUIRED is never undone.
 */
export async function syncInvoiceWithBooking(tx: Prisma.TransactionClient, bookingId: string): Promise<void> {
  const invoice = await tx.invoice.findUnique({ where: { bookingId }, select: { id: true } })
  if (!invoice) return
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { status: true, paymentStatus: true, confirmationCode: true },
  })
  const undone = booking.status === BookingStatus.CANCELLED || booking.paymentStatus === PaymentStatus.REFUNDED

  if (!undone && booking.paymentStatus === PaymentStatus.PAID) {
    await tx.invoice.updateMany({
      where: { bookingId, status: FAILED, lastErrorCode: { in: STOPPED_CODES } },
      data: { status: PENDING, attempts: 0, nextAttemptAt: new Date(), lastErrorCode: null, lastErrorMessage: null },
    })
    return
  }

  // Conditional writes: a worker that claims or issues the job meanwhile is not overwritten
  await tx.invoice.updateMany({
    where: { bookingId, status: { in: [PENDING, RETRYING] }, providerDocumentId: null, finalizeRequestedAt: null },
    data: {
      status: FAILED,
      lastErrorCode: CANCELLED_CODE,
      lastErrorMessage: 'The booking was cancelled, refunded or is no longer paid',
    },
  })
  if (!undone) return

  const { count } = await tx.invoice.updateMany({
    where: { bookingId, status: ISSUED },
    data: { status: CREDIT_NOTE_REQUIRED },
  })
  if (count === 0) return
  const { documentNumber, customerName } = await tx.invoice.findUniqueOrThrow({
    where: { bookingId },
    select: { documentNumber: true, customerName: true },
  })
  await createNotification(
    {
      type: NotificationType.SYSTEM,
      title: 'Nota de crédito necessária',
      message: `A reserva ${booking.confirmationCode} foi cancelada ou reembolsada e a fatura ${documentNumber} de ${customerName} já foi emitida. Emita a nota de crédito no InvoiceXpress.`,
      data: { bookingId, invoiceId: invoice.id },
    },
    tx,
  )
}

/** Tells the host that an issued invoice may need a partial credit note. The fiscal status stays. */
export async function notifyPartialRefund(
  tx: Prisma.TransactionClient,
  bookingId: string,
  refundedCents: number,
): Promise<void> {
  const invoice = await tx.invoice.findUnique({
    where: { bookingId },
    select: {
      id: true,
      status: true,
      documentNumber: true,
      customerName: true,
      booking: { select: { confirmationCode: true } },
    },
  })
  if (invoice?.status !== ISSUED) return
  await createNotification(
    {
      type: NotificationType.SYSTEM,
      title: 'Reembolso parcial: verificar fatura',
      message: `Foram reembolsados €${(refundedCents / 100).toFixed(2)} da reserva ${invoice.booking.confirmationCode}. Verifique se a fatura ${invoice.documentNumber} de ${invoice.customerName} precisa de uma nota de crédito parcial no InvoiceXpress (a caução não é faturada).`,
      data: { bookingId, invoiceId: invoice.id },
    },
    tx,
  )
}
