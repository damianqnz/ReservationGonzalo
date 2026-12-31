import type { Prisma } from '@/generated/prisma/client'
import { getInvoiceAmounts } from '@/domains/invoicing/lib/invoiceAmounts'

/**
 * Creates the booking's invoicing job on the transaction that confirms it, with a snapshot of the
 * customer and the amounts. A booking with nothing to invoice gets none; a second call changes nothing.
 * The job is released to the worker only when the property owner issues automatically.
 */
export async function createInvoiceJob(tx: Prisma.TransactionClient, bookingId: string): Promise<void> {
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    select: {
      guestName: true,
      guestEmail: true,
      guestCountry: true,
      fiscalName: true,
      fiscalTaxNumber: true,
      fiscalAddress: true,
      fiscalPostalCode: true,
      fiscalCity: true,
      fiscalCountry: true,
      totalPrice: true,
      cleaningFee: true,
      securityDeposit: true,
      discountAmount: true,
      property: { select: { ownerId: true } },
    },
  })
  if (!booking) return
  const amounts = getInvoiceAmounts(booking)
  if (!amounts.invoiceable) return

  const settings = await tx.invoicingSettings.findUnique({
    where: { id: 1 },
    select: { ownerId: true, autoIssue: true },
  })
  const released = settings?.autoIssue === true && settings.ownerId === booking.property.ownerId

  // skipDuplicates: a unique violation would abort the caller's transaction
  await tx.invoice.createMany({
    data: [
      {
        bookingId,
        idempotencyKey: `invoice:${bookingId}`,
        releasedAt: released ? new Date() : null,
        customerName: booking.fiscalName || booking.guestName,
        customerEmail: booking.guestEmail,
        customerTaxNumber: booking.fiscalTaxNumber || null,
        customerAddress: booking.fiscalAddress,
        customerPostalCode: booking.fiscalPostalCode,
        customerCity: booking.fiscalCity,
        customerCountry: booking.fiscalCountry || booking.guestCountry,
        accommodationCents: amounts.accommodationCents,
        cleaningFeeCents: amounts.cleaningFeeCents,
        totalCents: amounts.totalCents,
      },
    ],
    skipDuplicates: true,
  })
}
