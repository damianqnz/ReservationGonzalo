import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { formatDateTime } from '@/domains/invoicing/lib/dashboard/format'
import { attemptLabel, errorKey, providerMessage } from '@/domains/invoicing/lib/dashboard/invoiceView'
import { LIST_PATH } from '@/domains/invoicing/lib/dashboard/listParams'
import type { InvoiceErrorItem } from '@/domains/invoicing/types/dashboard'

const LINK = 'inline-flex min-h-11 items-center underline decoration-primary underline-offset-4 hover:text-primary'

/** Cards on a phone, the failure beside its invoice where there is room. */
export default function InvoiceErrorEntries({ errors }: { errors: InvoiceErrorItem[] }) {
  const t = useTranslations('Dashboard.invoicing')
  const locale = useLocale()

  return (
    <ul className="divide-y divide-line">
      {errors.map((entry) => {
        const code = [entry.errorCode, entry.httpStatus && `HTTP ${entry.httpStatus}`].filter(Boolean)
        const said = providerMessage(entry.errorCode, entry.message)
        return (
          <li key={entry.id} className="grid gap-3 p-4 text-sm text-text-main sm:px-5 lg:grid-cols-[1fr_16rem] lg:gap-8">
            <div className="min-w-0">
              <p className="font-medium">{t(attemptLabel(entry).stepKey)}</p>
              <p className="mt-1">{t(errorKey(entry.errorCode))}</p>
              {said && <p className="mt-1 break-words text-xs text-text-muted">{said}</p>}
              {code.length > 0 && <p className="mt-1 break-all font-mono text-xs text-text-muted">{code.join(' · ')}</p>}
              <time dateTime={entry.createdAt} className="mt-1 block text-xs text-text-muted">
                {formatDateTime(entry.createdAt, locale)}
              </time>
            </div>
            <div className="min-w-0 lg:text-right">
              <p className="break-words">{entry.customerName}</p>
              <div className="flex flex-wrap gap-x-4 lg:justify-end">
                <Link href={`${LIST_PATH}/${entry.invoiceId}`} className={LINK}>
                  {entry.documentNumber ?? t('errorLog.invoice')}
                </Link>
                <Link
                  href={`/dashboard/reservations?${new URLSearchParams({ search: entry.bookingCode })}`}
                  className={LINK}
                >
                  {entry.bookingCode}
                </Link>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
