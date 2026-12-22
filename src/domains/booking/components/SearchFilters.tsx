'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Filter, X } from 'lucide-react'
import { useTranslations } from 'next-intl'

const STATUS_OPTIONS = [
  { value: '',           labelKey: 'filters.all'       },
  { value: 'CONFIRMED',  labelKey: 'filters.confirmed' },
  { value: 'PENDING',    labelKey: 'filters.pending'   },
  { value: 'COMPLETED',  labelKey: 'filters.completed' },
  { value: 'CANCELLED',  labelKey: 'filters.cancelled' },
]

const DATE_OPTIONS = [
  { value: '',       labelKey: 'filters.all'       },
  { value: 'week',   labelKey: 'filters.thisWeek'  },
  { value: 'month',  labelKey: 'filters.thisMonth' },
]

interface SearchFiltersProps {
  currentStatus:     string
  currentSearch:     string
  currentPropertyId: string
  currentDateRange:  string
  properties:        { id: string; title: string }[]
}

export default function SearchFilters({
  currentStatus,
  currentSearch,
  currentPropertyId,
  currentDateRange,
  properties,
}: SearchFiltersProps) {
  const t            = useTranslations('Dashboard.booking')
  const router       = useRouter()
  const searchParams = useSearchParams()

  // Panel state
  const [open,    setOpen]    = useState(false)
  // Draft values (edited inside panel, applied on "Aplicar")
  const [dStatus,   setDStatus]   = useState(currentStatus)
  const [dProperty, setDProperty] = useState(currentPropertyId)
  const [dDate,     setDDate]     = useState(currentDateRange)

  const panelRef = useRef<HTMLDivElement>(null)
  const btnRef   = useRef<HTMLButtonElement>(null)

  // Sync drafts when props change (e.g. after navigation)
  const [prevStatus,     setPrevStatus]     = useState(currentStatus)
  const [prevPropertyId, setPrevPropertyId] = useState(currentPropertyId)
  const [prevDateRange,  setPrevDateRange]  = useState(currentDateRange)
  if (currentStatus !== prevStatus) {
    setPrevStatus(currentStatus)
    setDStatus(currentStatus)
  }
  if (currentPropertyId !== prevPropertyId) {
    setPrevPropertyId(currentPropertyId)
    setDProperty(currentPropertyId)
  }
  if (currentDateRange !== prevDateRange) {
    setPrevDateRange(currentDateRange)
    setDDate(currentDateRange)
  }

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (
        panelRef.current && !panelRef.current.contains(e.target as Node) &&
        btnRef.current   && !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const push = useCallback(
    (updates: Record<string, string>) => {
      const sp = new URLSearchParams(searchParams.toString())
      for (const [k, v] of Object.entries(updates)) {
        if (v) sp.set(k, v)
        else   sp.delete(k)
      }
      sp.delete('page')
      router.push(`?${sp.toString()}`)
    },
    [router, searchParams],
  )

  function apply() {
    push({ status: dStatus, propertyId: dProperty, dateRange: dDate })
    setOpen(false)
  }

  function clear() {
    setDStatus('')
    setDProperty('')
    setDDate('')
    push({ status: '', search: '', propertyId: '', dateRange: '' })
    setOpen(false)
  }

  const activeCount = [currentStatus, currentPropertyId, currentDateRange].filter(Boolean).length

  return (
    <div className="p-6 border-b border-line flex items-center gap-3">
      {/* Search */}
      <div className="relative flex-1 max-w-xs">
        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-text-muted text-lg pointer-events-none">
          search
        </span>
        <input
          type="text"
          placeholder={t('filters.searchPlaceholder')}
          defaultValue={currentSearch}
          className="w-full pl-9 pr-4 py-2 border border-line rounded-lg text-sm focus:ring-primary focus:border-primary outline-none"
          onKeyDown={(e) => {
            if (e.key === 'Enter') push({ search: (e.target as HTMLInputElement).value })
          }}
        />
      </div>

      {/* Filter button + panel */}
      <div className="relative">
        <button
          ref={btnRef}
          onClick={() => setOpen((v) => !v)}
          className={`relative flex items-center gap-2 px-3 py-2 border rounded-lg text-sm font-medium transition-colors ${
            open || activeCount > 0
              ? 'border-primary text-primary bg-red-500/10'
              : 'border-line text-text-main hover:bg-wash'
          }`}
        >
          <Filter size={15} />
          <span>{t('filters.filters')}</span>
          {activeCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 w-4 h-4 flex items-center justify-center bg-primary text-background text-[10px] font-bold rounded-full">
              {activeCount}
            </span>
          )}
        </button>

        {open && (
          <div
            ref={panelRef}
            className="absolute right-0 top-full mt-2 w-[280px] bg-surface border border-line rounded-xl shadow-lg z-40"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-line">
              <span className="text-sm font-bold text-text-main">{t('filters.filters')}</span>
              <button
                onClick={() => setOpen(false)}
                className="text-text-muted hover:text-text-main transition-colors"
              >
                <X size={15} />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-4">
              {/* Estado */}
              <div>
                <label htmlFor="searchfilters-1" className="block text-[10px] font-bold uppercase tracking-widest text-text-muted mb-1.5">
                  {t('filters.status')}
                </label>
                <select id="searchfilters-1"
                  value={dStatus}
                  onChange={(e) => setDStatus(e.target.value)}
                  className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
                >
                  {STATUS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{t(o.labelKey)}</option>
                  ))}
                </select>
              </div>

              {/* Propriedade */}
              {properties.length > 1 && (
                <div>
                  <label htmlFor="searchfilters-2" className="block text-[10px] font-bold uppercase tracking-widest text-text-muted mb-1.5">
                    {t('filters.property')}
                  </label>
                  <select id="searchfilters-2"
                    value={dProperty}
                    onChange={(e) => setDProperty(e.target.value)}
                    className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
                  >
                    <option value="">{t('filters.allProperties')}</option>
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>{p.title}</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Período */}
              <div>
                <label htmlFor="searchfilters-3" className="block text-[10px] font-bold uppercase tracking-widest text-text-muted mb-1.5">
                  {t('filters.period')}
                </label>
                <select id="searchfilters-3"
                  value={dDate}
                  onChange={(e) => setDDate(e.target.value)}
                  className="w-full border border-line rounded-lg px-3 py-2 text-sm focus:ring-primary focus:border-primary outline-none"
                >
                  {DATE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{t(o.labelKey)}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-line gap-2">
              <button
                onClick={clear}
                className="flex-1 py-2 text-sm font-semibold text-text-main border border-line rounded-lg hover:bg-wash transition-colors"
              >
                {t('filters.clear')}
              </button>
              <button
                onClick={apply}
                className="flex-1 py-2 text-sm font-semibold text-background bg-primary rounded-lg hover:opacity-90 transition-opacity"
              >
                {t('filters.apply')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
