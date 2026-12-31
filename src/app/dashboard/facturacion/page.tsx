import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { ReceiptText, SearchX } from 'lucide-react'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { InvoiceActionsProvider } from '@/domains/invoicing/components/InvoiceActions'
import InvoiceFilters from '@/domains/invoicing/components/InvoiceFilters'
import InvoiceList from '@/domains/invoicing/components/InvoiceList'
import InvoicingHeader from '@/domains/invoicing/components/InvoicingHeader'
import { LIST_PATH, listQuery } from '@/domains/invoicing/lib/dashboard/listParams'
import { parseListParams } from '@/domains/invoicing/lib/dashboard/parseListParams'
import { listInvoices } from '@/domains/invoicing/services/invoiceQueryService'
import PaginationLinks from '@/shared/components/ui/PaginationLinks'
import { requireInvoicingUser } from './requireInvoicingUser'

const PAGE_SIZE = 20

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export async function generateMetadata() {
  const t = await getTranslations('Dashboard.invoicing')
  return { title: t('metadata.list') }
}

export default async function InvoicingPage({ searchParams }: Props) {
  const user = await requireInvoicingUser()
  const t = await getTranslations('Dashboard.invoicing')
  const { filters, page } = parseListParams(await searchParams)
  const list = await listInvoices(
    user,
    filters,
    parsePagination({ page: String(page) }, { defaultSize: PAGE_SIZE, maxSize: PAGE_SIZE }),
  )

  const filtered = listQuery(filters) !== ''
  const noneYet = list.total === 0 && !filtered
  const EmptyIcon = noneYet ? ReceiptText : SearchX

  return (
    <InvoiceActionsProvider>
      <div className="space-y-6">
        <InvoicingHeader current="invoices" subtitle={t('count', { count: list.total })} />

        <div className="overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
          {!noneYet && <InvoiceFilters filters={filters} series={list.series} />}

          {list.invoices.length > 0 ? (
            <InvoiceList invoices={list.invoices} filters={filters} page={list.page} />
          ) : (
            <div className="px-6 py-16 text-center">
              <EmptyIcon size={32} aria-hidden className="mx-auto text-text-muted" />
              <h3 className="mt-3 text-xl text-text-main">{t(noneYet ? 'empty.title' : 'empty.noResultsTitle')}</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-text-muted">
                {t(noneYet ? 'empty.body' : 'empty.noResultsBody')}
              </p>
              {!noneYet && (
                <Link
                  href={LIST_PATH}
                  className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
                >
                  {t('filters.clear')}
                </Link>
              )}
            </div>
          )}

          {list.totalPages > 1 && (
            <div className="border-t border-line px-4 sm:px-5 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center">
              <PaginationLinks page={list.page} totalPages={list.totalPages} total={list.total} params={filters} />
            </div>
          )}
        </div>
      </div>
    </InvoiceActionsProvider>
  )
}
