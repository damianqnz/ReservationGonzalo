import Link from 'next/link'
import { useTranslations } from 'next-intl'

interface Props {
  page:       number
  totalPages: number
  total:      number
  /** Query params to keep on every page link (page itself is added here). */
  params?:    Record<string, string | undefined>
}

/** Previous / next links over `?page=`, same look as the reservations table. */
export default function PaginationLinks({ page, totalPages, total, params = {} }: Props) {
  const t = useTranslations('Dashboard.booking')
  if (totalPages <= 1) return null

  function hrefFor(p: number) {
    const sp = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value) sp.set(key, value)
    }
    if (p > 1) sp.set('page', String(p))
    return `?${sp.toString()}`
  }

  const linkClass = 'px-3 py-1.5 border border-white/10 rounded-lg hover:bg-white/5 font-medium'
  return (
    <nav className="flex items-center justify-between text-sm py-4" aria-label={t('table.pagination', { page, totalPages, total })}>
      <p className="text-text-muted">{t('table.pagination', { page, totalPages, total })}</p>
      <div className="flex gap-2">
        {page > 1 && (
          <Link href={hrefFor(page - 1)} className={linkClass}>{t('table.previous')}</Link>
        )}
        {page < totalPages && (
          <Link href={hrefFor(page + 1)} className={linkClass}>{t('table.next')}</Link>
        )}
      </div>
    </nav>
  )
}
