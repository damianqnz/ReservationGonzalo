/** VAT contained in a VAT-inclusive line, in cents. */
export const includedVatCents = (cents: number, vatRate: number): number => cents - Math.round(cents / (1 + vatRate / 100))

/** Amount without VAT, rounded line by line as the taxes of the document are. Null while the rate is unknown. */
export function netCents(lineCents: number[], vatRate: number | null): number | null {
  if (vatRate === null) return null
  return lineCents.reduce((sum, cents) => sum + cents - includedVatCents(cents, vatRate), 0)
}
