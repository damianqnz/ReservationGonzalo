import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Settings } from 'lucide-react'
import { LIST_PATH } from '@/domains/invoicing/lib/dashboard/listParams'

export type InvoicingSection = 'invoices' | 'errors' | 'settings'

const TABS = [
  { section: 'invoices', href: LIST_PATH },
  { section: 'errors', href: `${LIST_PATH}/errores` },
] as const

/** Title and navigation shared by the invoicing pages. */
export default function InvoicingHeader({ current, subtitle }: { current: InvoicingSection; subtitle?: string }) {
  const t = useTranslations('Dashboard.invoicing')

  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-3xl tracking-tight text-text-main">{t('title')}</h2>
          {subtitle && <p className="mt-1 text-text-muted">{subtitle}</p>}
        </div>
        <Link
          href={`${LIST_PATH}/configuracion`}
          aria-current={current === 'settings' ? 'page' : undefined}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-4 text-sm font-medium text-text-main hover:bg-wash aria-[current=page]:border-primary aria-[current=page]:text-primary"
        >
          <Settings size={16} aria-hidden />
          {t('nav.settings')}
        </Link>
      </div>
      <nav aria-label={t('nav.label')} className="flex gap-6 border-b border-line">
        {TABS.map(({ section, href }) => (
          <Link
            key={section}
            href={href}
            aria-current={current === section ? 'page' : undefined}
            className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent text-sm font-medium text-text-muted hover:text-text-main aria-[current=page]:border-primary aria-[current=page]:text-text-main"
          >
            {t(`nav.${section}`)}
          </Link>
        ))}
      </nav>
    </header>
  )
}
