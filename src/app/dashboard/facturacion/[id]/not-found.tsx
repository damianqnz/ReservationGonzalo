import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { LIST_PATH } from '@/domains/invoicing/lib/dashboard/listParams'

export default function InvoiceNotFound() {
  const t = useTranslations('Dashboard.invoicing')

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-line bg-surface p-10 text-center">
      <h2 className="text-2xl text-text-main">{t('notFound.title')}</h2>
      <p className="mt-2 text-sm text-text-muted">{t('notFound.body')}</p>
      <Link href={LIST_PATH} className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4">
        {t('detail.back')}
      </Link>
    </div>
  )
}
