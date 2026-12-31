import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { ArrowLeft } from 'lucide-react'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import {
  InvoiceActionsProvider,
  InvoiceMenu,
  InvoicePrimaryAction,
  type InvoiceActionTarget,
} from '@/domains/invoicing/components/InvoiceActions'
import InvoiceDocument from '@/domains/invoicing/components/InvoiceDocument'
import InvoiceHistory from '@/domains/invoicing/components/InvoiceHistory'
import InvoiceNotice from '@/domains/invoicing/components/InvoiceNotice'
import InvoiceStatusBadge from '@/domains/invoicing/components/InvoiceStatusBadge'
import { invoiceNotice, isUnconfirmed, pdfNotice, primaryOption } from '@/domains/invoicing/lib/dashboard/invoiceView'
import { listHref, listQuery } from '@/domains/invoicing/lib/dashboard/listParams'
import { parseListParams } from '@/domains/invoicing/lib/dashboard/parseListParams'
import { getInvoice } from '@/domains/invoicing/services/invoiceQueryService'
import { invoiceIdSchema } from '@/domains/invoicing/validations/dashboardSchema'
import { requireInvoicingUser } from '../requireInvoicingUser'

const HISTORY_SIZE = 10
const logPage = (page?: string) => parsePagination({ page }, { defaultSize: HISTORY_SIZE, maxSize: HISTORY_SIZE })

interface Props {
  params: Promise<{ id: string }>
  searchParams: Promise<{ list?: string | string[]; page?: string | string[]; pdf?: string | string[] }>
}

export async function generateMetadata() {
  const t = await getTranslations('Dashboard.invoicing')
  return { title: t('metadata.detail') }
}

export default async function InvoicePage({ params, searchParams }: Props) {
  const user = await requireInvoicingUser()
  const t = await getTranslations('Dashboard.invoicing')
  const id = invoiceIdSchema.safeParse((await params).id)
  if (!id.success) notFound()

  const { list, page, pdf } = await searchParams
  const from = parseListParams(Object.fromEntries(new URLSearchParams(typeof list === 'string' ? list : '')))
  const log = logPage(typeof page === 'string' ? page : undefined)
  const invoice = await getInvoice(user, id.data, log)
  if (!invoice) notFound()

  // The reason of a failed delivery is among the newest attempts, whatever page of the history is open
  const newest = log.page === 1 ? invoice : await getInvoice(user, id.data, logPage())
  const notice = invoiceNotice(newest ?? invoice)
  const pdfFailure = pdfNotice(pdf)
  const primary = primaryOption(invoice.actions)
  const target: InvoiceActionTarget = {
    id: invoice.id,
    label: `${invoice.documentNumber ?? t('table.noNumber')}, ${invoice.customerName}`,
    bookingCode: invoice.bookingCode,
    actions: invoice.actions,
    unconfirmed: isUnconfirmed(invoice),
  }

  return (
    <InvoiceActionsProvider>
      <div className="mx-auto max-w-3xl space-y-5">
        <Link
          href={listHref(from.filters, from.page)}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-text-muted hover:text-text-main"
        >
          <ArrowLeft size={16} aria-hidden />
          {t('detail.back')}
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="sr-only">{t('detail.title', { invoice: target.label })}</h2>
          <InvoiceStatusBadge invoice={invoice} />
          <div className="flex items-center gap-2">
            {primary && <InvoicePrimaryAction option={primary} target={target} />}
            <InvoiceMenu target={target} exclude={primary} />
          </div>
        </div>

        {pdfFailure && <InvoiceNotice notice={pdfFailure} />}
        {notice && <InvoiceNotice notice={notice} />}
        <InvoiceDocument invoice={invoice} />
        <InvoiceHistory attempts={invoice.attempts} list={listQuery(from.filters, from.page) || undefined} />
      </div>
    </InvoiceActionsProvider>
  )
}
