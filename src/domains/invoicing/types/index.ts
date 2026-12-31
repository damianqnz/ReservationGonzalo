export type InvoiceLineKind = 'ACCOMMODATION' | 'CLEANING_FEE'

export type InvoiceLine = {
  kind: InvoiceLineKind
  amountCents: number
}

export type InvoiceAmounts =
  | { invoiceable: false }
  | {
      invoiceable: true
      lines: InvoiceLine[]
      accommodationCents: number
      cleaningFeeCents: number
      totalCents: number
    }

export type TaxNumberError = 'EMPTY' | 'INVALID_CHARACTERS' | 'INVALID_LENGTH' | 'INVALID_CHECK_DIGIT'

export type TaxNumberResult = { ok: true; value: string } | { ok: false; reason: TaxNumberError }

export type InvoiceRunCounts = {
  issued: number
  retrying: number
  failed: number
}

export type InvoiceDeliveryCounts = {
  sent: number
  /** The PDF is still being generated */
  waiting: number
  retrying: number
  failed: number
}

export type InvoicePdf =
  | { status: 'ready'; bytes: Uint8Array; fileName: string }
  | { status: 'generating' }
  | { status: 'unavailable' }
