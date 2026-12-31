import { getTranslations } from 'next-intl/server'
import { CircleCheck } from 'lucide-react'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import InvoiceErrorEntries from '@/domains/invoicing/components/InvoiceErrorEntries'
import InvoicingHeader from '@/domains/invoicing/components/InvoicingHeader'
import { listInvoiceErrors } from '@/domains/invoicing/services/invoiceQueryService'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'
import { requireInvoicingUser } from '../requireInvoicingUser'

const PAGE_SIZE = 20

export async function generateMetadata() {
  const t = await getTranslations('Dashboard.invoicing')
  return { title: t('metadata.errors') }
}

export default async function InvoicingErrorsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireInvoicingUser()
  const t = await getTranslations('Dashboard.invoicing')
  const list = await listInvoiceErrors(
    user,
    parsePagination({ page: (await searchParams).page }, { defaultSize: PAGE_SIZE, maxSize: PAGE_SIZE }),
  )

  return (
    <div className="space-y-6">
      <InvoicingHeader current="errors" subtitle={t('errorLog.count', { count: list.total })} />

      <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
        {list.total === 0 ? (
          <div className="px-6 py-16 text-center">
            <CircleCheck size={32} aria-hidden className="mx-auto text-emerald-400" />
            <h3 className="mt-3 text-xl text-text-main">{t('errorLog.emptyTitle')}</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-text-muted">{t('errorLog.emptyBody')}</p>
          </div>
        ) : (
          <>
            <InvoiceErrorEntries errors={list.errors} />
            {list.totalPages > 1 && (
              <div className="border-t border-line px-4 sm:px-5 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
                <PaginationLinks page={list.page} totalPages={list.totalPages} total={list.total} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
