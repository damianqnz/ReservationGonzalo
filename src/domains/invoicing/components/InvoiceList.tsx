import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { InvoiceMenu, type InvoiceActionTarget } from '@/domains/invoicing/components/InvoiceActions'
import InvoiceStatusBadge from '@/domains/invoicing/components/InvoiceStatusBadge'
import { formatDate, formatMoney, formatStay } from '@/domains/invoicing/lib/dashboard/format'
import { isUnconfirmed } from '@/domains/invoicing/lib/dashboard/invoiceView'
import { detailHref } from '@/domains/invoicing/lib/dashboard/listParams'
import type { InvoiceListItem } from '@/domains/invoicing/types/dashboard'
import type { InvoiceListFilters } from '@/domains/invoicing/validations/dashboardSchema'

interface Props {
  invoices: InvoiceListItem[]
  filters: InvoiceListFilters
  page: number
}

const HEAD = 'px-3 py-3 text-xs font-medium uppercase tracking-wider text-text-muted first:pl-5'
const CELL = 'px-3 py-3 align-middle text-sm text-text-main first:pl-5'

/** A table where it fits, cards below that. */
export default function InvoiceList({ invoices, filters, page }: Props) {
  const t = useTranslations('Dashboard.invoicing')
  const locale = useLocale()

  const rows = invoices.map((invoice) => {
    const number = invoice.documentNumber ?? t('table.noNumber')
    const target: InvoiceActionTarget = {
      id: invoice.id,
      label: `${number}, ${invoice.customerName}`,
      bookingCode: invoice.bookingCode,
      actions: invoice.actions,
      unconfirmed: isUnconfirmed(invoice),
    }
    return {
      invoice,
      target,
      link: (
        <Link
          href={detailHref(invoice.id, filters, page)}
          aria-label={invoice.documentNumber ? undefined : `${number}, ${invoice.customerName}`}
          className="inline-flex min-h-11 items-center font-medium underline decoration-primary underline-offset-4 hover:text-primary"
        >
          {number}
        </Link>
      ),
      stay: formatStay(invoice.checkIn, invoice.checkOut, locale),
      date: invoice.issuedAt ? (
        formatDate(invoice.issuedAt, locale)
      ) : (
        <span className="text-text-muted">{formatDate(invoice.createdAt, locale)}</span>
      ),
      net: formatMoney(invoice.netCents, invoice.currency, locale),
      total: formatMoney(invoice.totalCents, invoice.currency, locale),
    }
  })

  return (
    <>
      <table className="hidden w-full text-left xl:table">
        <thead className="bg-wash">
          <tr>
            <th scope="col" className={HEAD}>{t('table.number')}</th>
            <th scope="col" className={HEAD}>{t('table.customer')}</th>
            <th scope="col" className={HEAD}>{t('table.booking')}</th>
            <th scope="col" className={HEAD}>{t('table.date')}</th>
            <th scope="col" className={`${HEAD} text-right`}>{t('table.net')}</th>
            <th scope="col" className={`${HEAD} text-right`}>{t('table.total')}</th>
            <th scope="col" className={HEAD}>{t('table.status')}</th>
            <th scope="col" className={HEAD}>
              <span className="sr-only">{t('table.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(({ invoice, target, link, stay, date, net, total }) => (
            <tr key={invoice.id} className="hover:bg-wash">
              <td className={CELL}>{link}</td>
              <td className={`${CELL} max-w-48 break-words`}>{invoice.customerName}</td>
              <td className={CELL}>
                <p>{invoice.bookingCode}</p>
                <p className="text-xs text-text-muted">{stay}</p>
              </td>
              <td className={`${CELL} whitespace-nowrap`}>{date}</td>
              <td className={`${CELL} whitespace-nowrap text-right tabular-nums`}>{net}</td>
              <td className={`${CELL} whitespace-nowrap text-right tabular-nums`}>{total}</td>
              <td className={CELL}>
                <InvoiceStatusBadge invoice={invoice} />
              </td>
              <td className={`${CELL} pr-3 text-right`}>
                <InvoiceMenu target={target} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-line xl:hidden">
        {rows.map(({ invoice, target, link, stay, date, net, total }) => (
          <li key={invoice.id} className="p-4 sm:px-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 text-sm text-text-main">
                {link}
                <p className="break-words font-medium">{invoice.customerName}</p>
              </div>
              <InvoiceMenu target={target} />
            </div>
            <div className="mt-2">
              <InvoiceStatusBadge invoice={invoice} />
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-text-main sm:grid-cols-4">
              <div>
                <dt className="text-xs text-text-muted">{t('table.booking')}</dt>
                <dd>
                  {invoice.bookingCode}
                  <span className="block text-xs text-text-muted">{stay}</span>
                </dd>
              </div>
              <div className="text-right sm:text-left">
                <dt className="text-xs text-text-muted">{t('table.date')}</dt>
                <dd>{date}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">{t('table.net')}</dt>
                <dd className="tabular-nums">{net}</dd>
              </div>
              <div className="text-right">
                <dt className="text-xs text-text-muted">{t('table.total')}</dt>
                <dd className="font-medium tabular-nums">{total}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}
