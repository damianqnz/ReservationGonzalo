'use client'

import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { MoreHorizontal, X } from 'lucide-react'
import {
  invoiceOptions,
  type InvoiceAction,
  type InvoiceOption,
} from '@/domains/invoicing/lib/dashboard/invoiceView'
import { requestInvoiceAction } from '@/domains/invoicing/lib/dashboard/requestInvoiceAction'
import type { InvoiceActions } from '@/domains/invoicing/types/dashboard'

export interface InvoiceActionTarget {
  id: string
  /** Names the invoice for screen readers */
  label: string
  bookingCode: string
  actions: InvoiceActions
  /** A finalize may already have happened: retrying means checking */
  unconfirmed: boolean
}

// Issuing runs after the response: the page is asked again for a minute
const REFRESH_EVERY_MS = 4_000
const REFRESHES = 15

const ActionContext = createContext<{ busy: boolean; run: (action: InvoiceAction, id: string) => void }>({
  busy: false,
  run: () => {},
})

/** Runs the actions of a page and announces their result. */
export function InvoiceActionsProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('Dashboard.invoicing')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; messageKey: string } | null>(null)
  const [queued, setQueued] = useState(0)
  const running = useRef(false)

  useEffect(() => {
    if (!queued) return
    let left = REFRESHES
    const timer = setInterval(() => {
      router.refresh()
      if (--left === 0) clearInterval(timer)
    }, REFRESH_EVERY_MS)
    return () => clearInterval(timer)
  }, [queued, router])

  async function run(action: InvoiceAction, id: string) {
    if (running.current) return
    if (!window.confirm(t(action === 'resend' ? 'confirm.resend' : 'confirm.issue'))) return
    running.current = true
    setBusy(true)
    setResult(null)
    const outcome = await requestInvoiceAction(action, id)
    running.current = false
    setBusy(false)
    setResult(outcome)
    if (outcome.ok) setQueued((count) => count + 1)
    // Also after a refusal: what the page shows may be what is out of date
    router.refresh()
  }

  return (
    <ActionContext value={{ busy, run }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-40 flex justify-end lg:bottom-6 lg:right-8"
      >
        {result && (
          <div
            className={`pointer-events-auto flex max-w-md items-start gap-2 rounded-xl border bg-surface py-1 pl-4 pr-1 text-sm text-text-main shadow-soft ${
              result.ok ? 'border-emerald-500/30' : 'border-red-500/30'
            }`}
          >
            <p className="py-3">{t(result.messageKey)}</p>
            <button
              type="button"
              onClick={() => setResult(null)}
              aria-label={t('feedback.dismiss')}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-wash hover:text-text-main"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </ActionContext>
  )
}

const LABEL_KEYS: Record<InvoiceOption, string> = {
  pdf: 'actions.pdf',
  download: 'actions.download',
  open: 'actions.open',
  issue: 'actions.issue',
  retry: 'actions.retry',
  resend: 'actions.resend',
  booking: 'actions.booking',
}

/** The link or button of one option; the props it receives come from the menu item. */
function OptionControl({
  option,
  target,
  className,
  ...rest
}: {
  option: InvoiceOption
  target: InvoiceActionTarget
  className: string
  ref?: React.Ref<HTMLElement>
}) {
  const t = useTranslations('Dashboard.invoicing')
  const { busy, run } = use(ActionContext)
  const label = t(option === 'retry' && target.unconfirmed ? 'actions.checkAgain' : LABEL_KEYS[option])
  const api = `/api/dashboard/invoices/${target.id}`
  const shared = { ...(rest as object), className }

  if (option === 'booking') {
    const search = new URLSearchParams({ search: target.bookingCode })
    return (
      <Link {...shared} href={`/dashboard/reservations?${search}`}>
        {label}
      </Link>
    )
  }
  if (option === 'download') {
    return (
      // No `download` attribute: a failure redirects to a page, which must not be saved as the file
      <a {...shared} href={`${api}/pdf?download=1`}>
        {label}
      </a>
    )
  }
  if (option === 'pdf' || option === 'open') {
    return (
      <a {...shared} href={`${api}/${option}`} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    )
  }
  const { onClick } = rest as { onClick?: React.MouseEventHandler }
  return (
    <button
      {...shared}
      type="button"
      disabled={busy}
      onClick={(event) => {
        onClick?.(event)
        run(option, target.id)
      }}
    >
      {label}
    </button>
  )
}

export function InvoicePrimaryAction({ option, target }: { option: InvoiceOption; target: InvoiceActionTarget }) {
  return (
    <OptionControl
      option={option}
      target={target}
      className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
    />
  )
}

/** The "..." menu with every option the invoice allows, but the ones already on screen. */
export function InvoiceMenu({ target, exclude }: { target: InvoiceActionTarget; exclude?: InvoiceOption | null }) {
  const t = useTranslations('Dashboard.invoicing')
  const options = invoiceOptions(target.actions).filter((option) => option !== exclude)

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={t('actions.menu', { invoice: target.label })}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-wash hover:text-text-main"
        >
          <MoreHorizontal size={20} aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="rg-menu-pop z-50 min-w-52 rounded-xl border border-line bg-surface p-1 shadow-soft"
        >
          {options.map((option) => (
            <DropdownMenu.Item key={option} asChild>
              <OptionControl
                option={option}
                target={target}
                className="flex min-h-11 w-full cursor-pointer items-center rounded-lg px-3 text-left text-sm text-text-main outline-none data-[highlighted]:bg-wash-strong disabled:opacity-50"
              />
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
