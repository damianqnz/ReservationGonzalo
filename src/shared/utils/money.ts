/** Currency amount for display; cents only when the amount has them. */
export function formatMoney(amount: number, currency: string, locale: string): string {
  const cents = Math.round(amount * 100)
  return new Intl.NumberFormat(locale === 'pt' ? 'pt-PT' : locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(cents / 100)
}
