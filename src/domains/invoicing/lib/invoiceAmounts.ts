import type { InvoiceAmounts, InvoiceLine } from '@/domains/invoicing/types'
import { getFinalPrice, getNightsTotal, toStripeAmount } from '@/domains/pricing/services/finalPrice'

/**
 * Invoice lines of a stored booking, in integer cents. The security deposit is not invoiced,
 * the discount comes off the accommodation, and the lines add up to the final price minus the deposit.
 * `invoiceable: false` means there is nothing to invoice and no job must be created.
 */
export function getInvoiceAmounts(booking: {
  totalPrice: number
  cleaningFee: number
  securityDeposit: number
  discountAmount?: number | null
}): InvoiceAmounts {
  const totalCents = toStripeAmount(getFinalPrice(booking)) - toStripeAmount(booking.securityDeposit)
  if (totalCents <= 0) return { invoiceable: false }

  const accommodationCents = Math.max(
    0,
    toStripeAmount(getNightsTotal(booking)) - toStripeAmount(booking.discountAmount ?? 0),
  )
  const cleaningFeeCents = totalCents - accommodationCents

  const lines: InvoiceLine[] = [
    { kind: 'ACCOMMODATION' as const, amountCents: accommodationCents },
    { kind: 'CLEANING_FEE' as const, amountCents: cleaningFeeCents },
  ].filter((line) => line.amountCents > 0)

  return { invoiceable: true, lines, accommodationCents, cleaningFeeCents, totalCents }
}
