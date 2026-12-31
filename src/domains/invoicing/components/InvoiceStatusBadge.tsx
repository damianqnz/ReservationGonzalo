import { useTranslations } from 'next-intl'
import { TriangleAlert } from 'lucide-react'
import { deliveryIssue, statusBadge } from '@/domains/invoicing/lib/dashboard/invoiceView'
import type { InvoiceListItem } from '@/domains/invoicing/types/dashboard'

export default function InvoiceStatusBadge({ invoice }: { invoice: InvoiceListItem }) {
  const t = useTranslations('Dashboard.invoicing')
  const badge = statusBadge(invoice)
  const delivery = deliveryIssue(invoice)

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <span className={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${badge.className}`}>
        {t(badge.labelKey)}
      </span>
      {delivery && (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-amber-300">
          <TriangleAlert size={12} aria-hidden className="shrink-0" />
          {t(delivery)}
        </span>
      )}
    </span>
  )
}
