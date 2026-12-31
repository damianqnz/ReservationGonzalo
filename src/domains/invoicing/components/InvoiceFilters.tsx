'use client'

import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Filter, Search } from 'lucide-react'
import { activeFilterCount, LIST_PATH, listHref, listQuery } from '@/domains/invoicing/lib/dashboard/listParams'
import type { InvoiceListFilters } from '@/domains/invoicing/validations/dashboardSchema'

const STATUSES = [
  'PENDING',
  'PROCESSING',
  'DRAFT_CREATED',
  'RETRYING',
  'ISSUED',
  'FAILED',
  'CREDIT_NOTE_REQUIRED',
] as const

const FIELD =
  'min-h-11 w-full min-w-0 rounded-lg border border-line bg-background px-3 text-sm text-text-main [color-scheme:dark]'

interface Props {
  filters: InvoiceListFilters
  series: { id: string; name: string | null }[]
}

export default function InvoiceFilters({ filters, series }: Props) {
  const t = useTranslations('Dashboard.invoicing')
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>(filters)

  // The URL wins: back, pagination and "clear" rewrite the form
  const query = listQuery(filters)
  const [applied, setApplied] = useState(query)
  if (query !== applied) {
    setApplied(query)
    setDraft(filters)
  }

  const count = activeFilterCount(filters)
  const field = (name: keyof InvoiceListFilters) => ({
    id: `invoice-filter-${name}`,
    name,
    value: draft[name] ?? '',
    onChange: (event: { target: { value: string } }) => setDraft({ ...draft, [name]: event.target.value }),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setOpen(false)
    startTransition(() => router.push(listHref(draft as InvoiceListFilters)))
  }

  const label = (name: string, text: string) => (
    <label htmlFor={`invoice-filter-${name}`} className="mb-1.5 block text-xs font-medium text-text-muted">
      {text}
    </label>
  )

  return (
    <form role="search" onSubmit={submit} aria-busy={pending} className="border-b border-line p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            {...field('customer')}
            type="search"
            enterKeyHint="search"
            maxLength={200}
            aria-label={t('filters.search')}
            placeholder={t('filters.searchPlaceholder')}
            className={`${FIELD} pl-9`}
          />
        </div>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="invoice-filter-panel"
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:bg-wash ${
            count > 0 ? 'border-primary text-primary' : 'border-line text-text-main'
          }`}
        >
          <Filter size={15} aria-hidden />
          {t('filters.button')}
          {count > 0 && (
            <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-xs text-background">
              <span aria-hidden>{count}</span>
              <span className="sr-only">{t('filters.active', { count })}</span>
            </span>
          )}
        </button>
        {query && (
          <Link href={LIST_PATH} className="inline-flex min-h-11 items-center px-2 text-sm text-primary underline underline-offset-4">
            {t('filters.clear')}
          </Link>
        )}
        {pending && (
          <span role="status" className="text-sm text-text-muted">
            {t('filters.loading')}
          </span>
        )}
      </div>

      <div id="invoice-filter-panel" hidden={!open}>
        <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            {label('from', t('filters.from'))}
            <input {...field('from')} type="date" min="2000-01-01" max={draft.to || '2999-12-31'} className={FIELD} />
          </div>
          <div>
            {label('to', t('filters.to'))}
            <input {...field('to')} type="date" min={draft.from || '2000-01-01'} max="2999-12-31" className={FIELD} />
          </div>
          <div>
            {label('status', t('filters.status'))}
            <select {...field('status')} className={FIELD}>
              <option value="">{t('filters.all')}</option>
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(`status.${status}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            {label('booking', t('filters.booking'))}
            <input {...field('booking')} type="text" maxLength={50} autoCapitalize="characters" className={FIELD} />
          </div>
          <div>
            {label('series', t('filters.series'))}
            <select {...field('series')} className={FIELD}>
              <option value="">{t('filters.all')}</option>
              {series.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name ?? id}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button
          type="submit"
          className="mt-4 min-h-11 w-full rounded-lg bg-primary px-6 text-sm font-medium text-background hover:opacity-90 sm:w-auto"
        >
          {t('filters.apply')}
        </button>
      </div>
    </form>
  )
}
