'use client'

import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Check, ChevronLeft, ChevronRight, Star, Tag, Trash2, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import { resolveLocale } from '@/i18n/config'
import type { UploadedImage } from '@/domains/property/components/ImageUploader'
import {
  ORDERED_PHOTO_CATEGORIES,
  normalizePhotoCategory,
} from '@/domains/property/lib/photoManager'

function SheetSurface({ children }: { children: ReactNode }) {
  return (
    <>
      <Dialog.Overlay className="rg-drawer-overlay fixed inset-0 z-[60] bg-background/75 backdrop-blur-sm" />
      <Dialog.Content className="fixed inset-x-0 bottom-0 z-[70] max-h-[85dvh] w-full max-w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] font-body text-text-main shadow-soft starting:translate-y-6 starting:opacity-0 translate-y-0 opacity-100 transition-[translate,opacity] duration-200 ease-out motion-safe:transition-[translate,opacity] motion-reduce:translate-y-0 motion-reduce:starting:translate-y-0 sm:inset-x-auto sm:bottom-6 sm:left-1/2 sm:w-[min(24rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:rounded-2xl sm:border sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1 w-10 rounded-full bg-wash-strong sm:hidden"
        />
        {children}
      </Dialog.Content>
    </>
  )
}

function SheetHeader({
  title,
  description,
  onBack,
}: {
  title: string
  description?: string
  onBack?: () => void
}) {
  const tCommon = useTranslations('Dashboard.common')

  return (
    <div className="flex items-start justify-between gap-3 min-w-0">
      <div className="flex min-w-0 flex-1 items-start gap-1">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={tCommon('back')}
            className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors active:bg-wash"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0 flex-1 pt-1">
          <Dialog.Title className="font-display text-lg text-text-main break-words">
            {title}
          </Dialog.Title>
          {description && (
            <Dialog.Description className="mt-0.5 text-xs text-text-muted break-words">
              {description}
            </Dialog.Description>
          )}
        </div>
      </div>
      <Dialog.Close asChild>
        <button
          type="button"
          aria-label={tCommon('close')}
          className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors active:bg-wash"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </Dialog.Close>
    </div>
  )
}

interface AddPhotoSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectCategory: (category: ImageCategory) => void
}

export function AddPhotoSheet({
  open,
  onOpenChange,
  onSelectCategory,
}: AddPhotoSheetProps) {
  const t = useTranslations('Dashboard.photos')
  const locale = resolveLocale(useLocale())

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <SheetSurface>
        <SheetHeader title={t('addPhoto')} description={t('addSheetDescription')} />
        <div className="mt-4 grid grid-cols-2 gap-2 min-w-0">
          {ORDERED_PHOTO_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              onClick={() => {
                onSelectCategory(category)
                onOpenChange(false)
              }}
              className="flex min-h-11 min-w-0 items-center rounded-xl border border-line bg-wash px-3 py-2 text-left text-sm font-medium text-text-main transition-colors active:bg-wash-strong"
            >
              <span className="min-w-0 break-words">
                {IMAGE_CATEGORIES[category].label[locale]}
              </span>
            </button>
          ))}
        </div>
      </SheetSurface>
    </Dialog.Root>
  )
}

interface PhotoActionSheetProps {
  image: UploadedImage | null
  open: boolean
  step: 'actions' | 'category'
  onOpenChange: (open: boolean) => void
  onStepChange: (step: 'actions' | 'category') => void
  onSetCover: () => void
  onSelectCategory: (category: ImageCategory) => void
  onRequestDelete: () => void
}

export function PhotoActionSheet({
  image,
  open,
  step,
  onOpenChange,
  onStepChange,
  onSetCover,
  onSelectCategory,
  onRequestDelete,
}: PhotoActionSheetProps) {
  const t = useTranslations('Dashboard.photos')
  const locale = resolveLocale(useLocale())

  if (!image) return null
  const currentCategory = normalizePhotoCategory(image.category)

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <SheetSurface>
        {step === 'category' ? (
          <>
            <SheetHeader
              title={t('categoriesTitle')}
              onBack={() => onStepChange('actions')}
            />
            <div className="mt-4 grid grid-cols-2 gap-2 min-w-0">
              {ORDERED_PHOTO_CATEGORIES.map((category) => {
                const current = currentCategory === category
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={current}
                    onClick={() => {
                      onSelectCategory(category)
                      onOpenChange(false)
                    }}
                    className={`flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors ${
                      current
                        ? 'border-primary bg-primary/10 text-text-main'
                        : 'border-line bg-wash text-text-main active:bg-wash-strong'
                    }`}
                  >
                    <span className="min-w-0 break-words">
                      {IMAGE_CATEGORIES[category].label[locale]}
                    </span>
                    {current && (
                      <Check size={16} aria-hidden="true" className="shrink-0 text-primary" />
                    )}
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <>
            <SheetHeader
              title={t('actionsTitle')}
              description={t('actionsDescription')}
            />
            <div className="mt-3 space-y-1 min-w-0">
              <button
                type="button"
                disabled={image.isCover}
                onClick={() => {
                  onSetCover()
                  onOpenChange(false)
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-text-main transition-colors active:bg-wash disabled:cursor-default disabled:text-text-muted"
              >
                {image.isCover ? (
                  <Check size={18} aria-hidden="true" className="shrink-0 text-primary" />
                ) : (
                  <Star size={18} aria-hidden="true" className="shrink-0" />
                )}
                <span className="min-w-0 flex-1 break-words">
                  {image.isCover ? t('isCover') : t('setCover')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onStepChange('category')}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-text-main transition-colors active:bg-wash"
              >
                <Tag size={18} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 flex-1 break-words">{t('changeCategory')}</span>
                <span className="max-w-[45%] min-w-0 truncate text-xs text-text-muted">
                  {IMAGE_CATEGORIES[currentCategory].label[locale]}
                </span>
                <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-text-muted" />
              </button>

              <button
                type="button"
                onClick={() => {
                  onRequestDelete()
                  onOpenChange(false)
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-red-400 transition-colors active:bg-red-500/10"
              >
                <Trash2 size={18} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 flex-1 break-words">{t('delete')}</span>
              </button>
            </div>
          </>
        )}
      </SheetSurface>
    </Dialog.Root>
  )
}

interface PhotoDeleteDialogProps {
  image: UploadedImage | null
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

export function PhotoDeleteDialog({
  image,
  open,
  pending,
  onOpenChange,
  onConfirm,
}: PhotoDeleteDialogProps) {
  const t = useTranslations('Dashboard.photos')
  const tCommon = useTranslations('Dashboard.common')

  if (!image) return null

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <Dialog.Overlay className="rg-drawer-overlay fixed inset-0 z-[60] bg-background/75 backdrop-blur-sm" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-[70] w-[min(22rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-5 font-body text-text-main shadow-soft starting:scale-95 starting:opacity-0 scale-100 opacity-100 transition-[scale,opacity] duration-200 ease-out motion-reduce:starting:scale-100">
        <div className="flex justify-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-red-400">
            <Trash2 size={22} aria-hidden="true" />
          </span>
        </div>
        <Dialog.Title className="mt-3 text-center font-display text-lg text-text-main break-words">
          {t('deleteTitle')}
        </Dialog.Title>
        <Dialog.Description className="mt-1 text-center text-sm text-text-muted break-words">
          {t('deleteDescription')}
        </Dialog.Description>
        <div className="mt-5 flex flex-col-reverse gap-2 min-w-0 sm:flex-row">
          <Dialog.Close asChild>
            <button
              type="button"
              disabled={pending}
              className="min-h-11 flex-1 rounded-xl border border-line bg-wash px-4 text-sm font-medium text-text-main transition-colors active:bg-wash-strong disabled:opacity-50"
            >
              {tCommon('cancel')}
            </button>
          </Dialog.Close>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="min-h-11 flex-1 rounded-xl bg-red-600 px-4 text-sm font-medium text-text-main transition-[background-color,opacity,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {pending ? t('deleting') : tCommon('delete')}
          </button>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  )
}
