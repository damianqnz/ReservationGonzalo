import { useLocale, useTranslations } from 'next-intl'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'
import { formatDateTime } from '@/domains/invoicing/lib/dashboard/format'
import { attemptLabel, providerMessage } from '@/domains/invoicing/lib/dashboard/invoiceView'
import type { InvoiceDetail } from '@/domains/invoicing/types/dashboard'

interface Props {
  attempts: InvoiceDetail['attempts']
  /** Kept on the page links */
  list?: string
}

export default function InvoiceHistory({ attempts, list }: Props) {
  const t = useTranslations('Dashboard.invoicing')
  const locale = useLocale()

  return (
    <section aria-labelledby="invoice-history">
      <h3 id="invoice-history" className="text-xl text-text-main">
        {t('history.title')}
      </h3>
      {attempts.total === 0 ? (
        <p className="mt-2 text-sm text-text-muted">{t('history.empty')}</p>
      ) : (
        <ol className="mt-3 divide-y divide-line border-y border-line">
          {attempts.items.map((attempt) => {
            const { stepKey, resultKey } = attemptLabel(attempt)
            const code = [attempt.errorCode, attempt.httpStatus && `HTTP ${attempt.httpStatus}`].filter(Boolean)
            const said = providerMessage(attempt.errorCode, attempt.message)
            return (
              <li key={attempt.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3 text-sm">
                <div className="min-w-0">
                  <p className="text-text-main">
                    {t(stepKey)}: {t(resultKey)}
                  </p>
                  {code.length > 0 && <p className="break-all font-mono text-xs text-text-muted">{code.join(' · ')}</p>}
                  {said && <p className="break-words text-xs text-text-muted">{said}</p>}
                </div>
                <time dateTime={attempt.createdAt} className="text-text-muted">
                  {formatDateTime(attempt.createdAt, locale)}
                </time>
              </li>
            )
          })}
        </ol>
      )}
      <div className="[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
        <PaginationLinks page={attempts.page} totalPages={attempts.totalPages} total={attempts.total} params={{ list }} />
      </div>
    </section>
  )
}
