import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatMoney, formatStay } from '@/domains/invoicing/lib/dashboard/format'
import type { InvoiceDetail } from '@/domains/invoicing/types/dashboard'

const HEADING = 'font-body text-xs uppercase tracking-widest text-text-muted'

/** A summary that looks like the document; the fiscal one is the PDF. */
export default function InvoiceDocument({ invoice }: { invoice: InvoiceDetail }) {
  const t = useTranslations('Dashboard.invoicing')
  const locale = useLocale()
  const { customer, amounts, netCents } = invoice
  const money = (cents: number | null) => formatMoney(cents, amounts.currency, locale)

  const country =
    customer.country && /^[a-z]{2}$/i.test(customer.country)
      ? new Intl.DisplayNames([locale], { type: 'region' }).of(customer.country.toUpperCase())
      : customer.country
  const address = [customer.address, [customer.postalCode, customer.city].filter(Boolean).join(' '), country].filter(
    Boolean,
  )

  const details = [
    ['number', invoice.documentNumber ?? t('table.noNumber')],
    ['date', invoice.issuedAt ? formatDate(invoice.issuedAt, locale) : '—'],
    ['booking', invoice.bookingCode],
    ['stay', formatStay(invoice.checkIn, invoice.checkOut, locale)],
    ['series', invoice.series ? (invoice.series.name ?? invoice.series.id) : '—'],
    ['atcud', invoice.atcud ?? '—'],
  ] as const

  const nights = Math.round((Date.parse(invoice.checkOut) - Date.parse(invoice.checkIn)) / 86_400_000)
  const lines = [
    { key: 'accommodation', cents: amounts.accommodationCents, note: t('document.nights', { count: nights }) },
    { key: 'cleaning', cents: amounts.cleaningFeeCents, note: null },
  ].filter((line) => line.cents > 0)

  const vatLabel =
    amounts.vatRate === null
      ? t('document.vatUnknown')
      : amounts.vatRate === 0
        ? t('document.vatExempt', { code: amounts.exemptionCode ?? '—' })
        : t('document.vat', { rate: new Intl.NumberFormat(locale).format(amounts.vatRate) })

  return (
    <article className="overflow-hidden rounded-xl border border-t-4 border-line border-t-primary bg-surface text-sm text-text-main shadow-soft">
      <div className="space-y-6 p-4 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 break-words text-xl">{invoice.propertyTitle}</h3>
          <p className="font-display text-3xl text-text-muted">{t('document.title')}</p>
        </div>

        <div className="grid gap-6 rounded-lg bg-wash p-4 sm:grid-cols-2">
          <section className="min-w-0">
            <h4 className={HEADING}>{t('document.billTo')}</h4>
            <p className="mt-2 break-words text-base font-medium">{customer.name}</p>
            <p className="mt-1 text-text-muted">
              {customer.taxNumber ? t('document.taxNumber', { number: customer.taxNumber }) : t('document.finalConsumer')}
            </p>
            <p className="break-all text-text-muted">{customer.email}</p>
            {address.map((part) => (
              <p key={part} className="break-words text-text-muted">
                {part}
              </p>
            ))}
          </section>
          <section className="min-w-0">
            <h4 className={HEADING}>{t('document.details')}</h4>
            <dl className="mt-2 space-y-1">
              {details.map(([key, value]) => (
                <div key={key} className="flex justify-between gap-4">
                  <dt className="shrink-0 text-text-muted">{t(`document.${key}`)}</dt>
                  <dd className="min-w-0 break-words text-right">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <table className="w-full">
          <thead className="border-b border-line">
            <tr>
              <th scope="col" className={`${HEADING} py-2 text-left font-normal`}>{t('document.description')}</th>
              <th scope="col" className={`${HEADING} py-2 text-right font-normal`}>{t('document.amount')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dashed divide-line border-b border-line">
            {lines.map((line) => (
              <tr key={line.key}>
                <td className="py-3">
                  {t(`document.${line.key}`)}
                  {line.note && <span className="ml-2 whitespace-nowrap text-xs text-text-muted">{line.note}</span>}
                </td>
                <td className="whitespace-nowrap py-3 text-right tabular-nums">{money(line.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto w-full max-w-xs space-y-2 tabular-nums">
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">{t('document.subtotal')}</dt>
            <dd>{money(netCents)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-text-muted">{vatLabel}</dt>
            <dd>{money(netCents === null ? null : amounts.totalCents - netCents)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3">
            <dt className="text-text-muted">{t('document.total')}</dt>
            <dd className="font-display text-3xl">{money(amounts.totalCents)}</dd>
          </div>
        </dl>

        <p className="text-xs text-text-muted">{t('document.summaryOnly')}</p>
      </div>
    </article>
  )
}
