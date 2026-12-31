import { useTranslations } from 'next-intl'
import { AlertTriangle, CircleX, Info } from 'lucide-react'
import type { InvoiceNoticeContent } from '@/domains/invoicing/lib/dashboard/invoiceView'

const TONES = {
  danger: { box: 'border-red-500/30 bg-red-500/10', icon: 'text-red-400', Icon: CircleX },
  warning: { box: 'border-amber-500/30 bg-amber-500/10', icon: 'text-amber-300', Icon: AlertTriangle },
  info: { box: 'border-line bg-wash', icon: 'text-text-muted', Icon: Info },
}

export default function InvoiceNotice({ notice }: { notice: InvoiceNoticeContent }) {
  const t = useTranslations('Dashboard.invoicing')
  const { box, icon, Icon } = TONES[notice.tone]

  return (
    <section className={`flex gap-3 rounded-lg border p-4 ${box}`}>
      <Icon size={18} aria-hidden className={`mt-0.5 shrink-0 ${icon}`} />
      <div className="min-w-0">
        <h3 className="font-body text-sm font-medium text-text-main">{t(notice.titleKey)}</h3>
        <p className="mt-1 text-sm text-text-muted">{t(notice.bodyKey)}</p>
        {notice.detail && <p className="mt-2 break-words text-xs text-text-muted">{notice.detail}</p>}
      </div>
    </section>
  )
}
