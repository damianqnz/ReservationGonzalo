'use client'

import { useRef, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'

/** Bottom sheet on phones, centred dialog from `sm` up; mounted only while open. */
export default function CalendarSheet({
  title,
  description,
  onClose,
  children,
}: {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
}) {
  const tCommon = useTranslations('Dashboard.common')
  const opener = useRef<HTMLElement | null>(null)

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="rg-drawer-overlay fixed inset-0 z-[60] bg-background/75 backdrop-blur-sm" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement | null }}
          onCloseAutoFocus={(event) => { event.preventDefault(); opener.current?.focus() }}
          className="fixed inset-x-0 bottom-0 z-[70] max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t border-line bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3 font-body text-text-main shadow-soft transition-[translate,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] starting:translate-y-8 starting:opacity-0 motion-reduce:starting:translate-y-0 sm:inset-0 sm:m-auto sm:h-fit sm:w-[28rem] sm:rounded-2xl sm:border sm:p-5"
        >
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0 pt-2">
              <Dialog.Title className="font-display text-xl break-words">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="mt-0.5 text-sm text-text-muted break-words">{description}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label={tCommon('close')}
                className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted active:bg-wash"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export const primaryButton =
  'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-[opacity,scale] duration-150 active:scale-[0.98] disabled:opacity-50 motion-reduce:active:scale-100'
export const secondaryButton =
  'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-medium text-text-main active:bg-wash'
