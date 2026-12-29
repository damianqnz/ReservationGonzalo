'use client'

import { useRef, useState } from 'react'
import {
  AlertCircle,
  EllipsisVertical,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Plus,
  Star,
  X,
} from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import { resolveLocale } from '@/i18n/config'
import type { UploadedImage } from '@/domains/property/components/ImageUploader'
import {
  buildPhotoFilterChips,
  filterPhotos,
  normalizePhotoCategory,
  reorderPhotos,
  resolveActiveFilter,
  type PhotoCategoryFilter,
} from '@/domains/property/lib/photoManager'
import {
  AddPhotoSheet,
  PhotoActionSheet,
  PhotoDeleteDialog,
} from '@/domains/property/components/photos/PhotoSheets'

export interface PhotoManagerProps {
  images: UploadedImage[]
  emptyHint: string
  uploadingCount: number
  error: string | null
  onDismissError: () => void
  onAddFiles: (files: File[], category: ImageCategory) => void | Promise<void>
  onSetCover: (image: UploadedImage) => void | Promise<void>
  onMoveCategory: (image: UploadedImage, category: ImageCategory) => void | Promise<void>
  onDelete: (image: UploadedImage) => void | Promise<void>
  onReorder?: (ordered: UploadedImage[]) => void | Promise<void>
  maxImages?: number
  defaultDropCategory?: ImageCategory
}

export default function PhotoManager({
  images,
  emptyHint,
  uploadingCount,
  error,
  onDismissError,
  onAddFiles,
  onSetCover,
  onMoveCategory,
  onDelete,
  onReorder,
  maxImages,
  defaultDropCategory = 'SALA',
}: PhotoManagerProps) {
  const t = useTranslations('Dashboard.photos')
  const tCommon = useTranslations('Dashboard.common')
  const locale = resolveLocale(useLocale())

  const [activeFilter, setActiveFilter] = useState<PhotoCategoryFilter>('ALL')
  const [addSheetOpen, setAddSheetOpen] = useState(false)
  const [actionTarget, setActionTarget] = useState<UploadedImage | null>(null)
  const [actionStep, setActionStep] = useState<'actions' | 'category'>('actions')
  const [deleteTarget, setDeleteTarget] = useState<UploadedImage | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dropActive, setDropActive] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const pendingCategoryRef = useRef<ImageCategory | null>(null)
  const addBatchRef = useRef(false)

  const chips = buildPhotoFilterChips(images)
  const effectiveFilter = resolveActiveFilter(activeFilter, chips)
  const visibleImages = filterPhotos(images, effectiveFilter)
  const atLimit = maxImages !== undefined && images.length >= maxImages
  const busy = uploadingCount > 0
  const addDisabled = busy || atLimit

  // ── Adding photos ───────────────────────────────────────────────────────────

  function openAddSheet() {
    if (addDisabled || addBatchRef.current) return
    setAddSheetOpen(true)
  }

  function handlePickCategory(category: ImageCategory) {
    pendingCategoryRef.current = category
    setAddSheetOpen(false)
    fileInputRef.current?.click()
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files ? Array.from(e.target.files) : []
    const category = pendingCategoryRef.current ?? ORDERED_FALLBACK_CATEGORY
    pendingCategoryRef.current = null
    e.target.value = ''
    if (files.length > 0) startAddBatch(files, category)
  }

  function startAddBatch(files: File[], category: ImageCategory) {
    if (addDisabled || addBatchRef.current) return
    addBatchRef.current = true
    try {
      void Promise.resolve(onAddFiles(files, category)).finally(() => {
        addBatchRef.current = false
      })
    } catch {
      addBatchRef.current = false
    }
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer?.types?.includes('Files')) return
    e.preventDefault()
    setDropActive(true)
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDropActive(false)
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : []
    if (files.length === 0) return
    const category =
      effectiveFilter === 'ALL' ? defaultDropCategory : effectiveFilter
    startAddBatch(files, category)
  }

  // ── Per-photo actions ───────────────────────────────────────────────────────

  function openActions(image: UploadedImage) {
    setActionStep('actions')
    setActionTarget(image)
  }

  function handleSetCover() {
    if (actionTarget) void onSetCover(actionTarget)
  }

  function handleSelectCategory(category: ImageCategory) {
    if (actionTarget) void onMoveCategory(actionTarget, category)
  }

  function handleRequestDelete() {
    if (actionTarget) setDeleteTarget(actionTarget)
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleting(true)
    try {
      await onDelete(target)
    } finally {
      setDeleting(false)
      setDeleteTarget(null)
    }
  }

  // ── Desktop reorder (rooms keep drag to reorder) ────────────────────────────

  function handleCardDragStart(index: number) {
    if (!onReorder) return
    setDragIndex(index)
  }

  function handleCardDrop(e: React.DragEvent<HTMLLIElement>, index: number) {
    if (!onReorder || dragIndex === null) return
    e.preventDefault()
    e.stopPropagation()
    const ordered = reorderPhotos(images, dragIndex, index)
    setDragIndex(null)
    if (ordered !== images) void onReorder(ordered)
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div
      className={`min-w-0 max-w-full space-y-4 rounded-2xl transition-shadow ${
        dropActive ? 'ring-2 ring-primary/50' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDrop}
    >
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-400 min-w-0"
        >
          <AlertCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <p className="min-w-0 flex-1 break-words">{error}</p>
          <button
            type="button"
            onClick={onDismissError}
            aria-label={tCommon('close')}
            className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors active:bg-wash"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {uploadingCount > 0 && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-text-main min-w-0"
        >
          <Loader2
            size={16}
            aria-hidden="true"
            className="shrink-0 animate-spin text-primary"
          />
          <span className="min-w-0 break-words">
            {uploadingCount > 1
              ? t('uploadingCount', { count: uploadingCount })
              : t('uploading')}
          </span>
        </div>
      )}

      {images.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-w-0">
          <span className="min-w-0 text-sm font-medium text-text-main break-words">
            {maxImages !== undefined
              ? t('countOfMax', { count: images.length, max: maxImages })
              : t('count', { count: images.length })}
          </span>
          <button
            type="button"
            onClick={openAddSheet}
            disabled={addDisabled}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-[background-color,opacity,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={18} aria-hidden="true" />
            {t('addPhoto')}
          </button>
        </div>
      )}

      {atLimit && (
        <p className="text-xs text-text-muted break-words">
          {t('limitReached', { max: maxImages })}
        </p>
      )}

      {images.length > 0 && (
        <div
          role="group"
          aria-label={t('filterLabel')}
          className="hide-scrollbar -mx-1 min-w-0 max-w-full touch-pan-y overflow-x-auto overscroll-x-contain px-1"
        >
          <div className="flex w-max gap-2 py-1">
            {chips.map((chip) => {
              const active = effectiveFilter === chip.category
              const label =
                chip.category === 'ALL'
                  ? t('filterAll')
                  : IMAGE_CATEGORIES[chip.category].label[locale]
              return (
                <button
                  key={chip.category}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setActiveFilter(chip.category)}
                  className={`flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'border-primary bg-primary text-background'
                      : 'border-line bg-surface text-text-main active:bg-wash'
                  }`}
                >
                  <span>{label}</span>
                  <span className={active ? 'text-background/80' : 'text-text-muted'}>
                    {chip.count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {images.length === 0 ? (
        <div className="flex min-w-0 flex-col items-center gap-3 rounded-2xl border border-line bg-surface p-6 sm:p-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-wash text-text-muted">
            <ImageIcon size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="font-display text-lg text-text-main break-words">
              {t('emptyTitle')}
            </p>
            <p className="text-sm text-text-muted break-words">{emptyHint}</p>
          </div>
          <button
            type="button"
            onClick={openAddSheet}
            disabled={addDisabled}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-background transition-[background-color,opacity,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={18} aria-hidden="true" />
            {t('addPhoto')}
          </button>
        </div>
      ) : (
        <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 [&>*]:min-w-0">
          {visibleImages.map((image) => {
            const cardIndex = images.findIndex((item) => item.id === image.id)
            const category = normalizePhotoCategory(image.category)
            return (
              <li
                key={image.id}
                className="min-w-0"
                draggable={Boolean(onReorder)}
                onDragStart={() => handleCardDragStart(cardIndex)}
                onDragEnd={() => setDragIndex(null)}
                onDragOver={(e) => {
                  if (dragIndex !== null) e.preventDefault()
                }}
                onDrop={(e) => handleCardDrop(e, cardIndex)}
              >
                <article
                  className={`relative overflow-hidden rounded-xl border bg-wash ${
                    image.isCover ? 'border-primary' : 'border-line'
                  } ${dragIndex === cardIndex ? 'opacity-50' : ''}`}
                >
                  <div className="relative aspect-[4/3]">
                    {image.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={image.url}
                        alt={image.alt ?? ''}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <ImageOff size={22} className="text-text-muted" />
                      </div>
                    )}

                    {image.isCover && (
                      <span className="absolute left-2 top-2 flex max-w-[calc(100%-3.75rem)] items-center gap-1 rounded-full bg-primary px-2 py-1 text-[10px] font-medium leading-none text-background">
                        <Star
                          size={11}
                          aria-hidden="true"
                          className="shrink-0 fill-current"
                        />
                        <span className="truncate">{t('cover')}</span>
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => openActions(image)}
                      aria-label={t('photoActions', { index: cardIndex + 1 })}
                      aria-haspopup="dialog"
                      className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-background/75 text-text-main backdrop-blur-sm transition-transform duration-150 active:scale-95"
                    >
                      <EllipsisVertical size={18} aria-hidden="true" />
                    </button>

                    <span className="absolute inset-x-2 bottom-2 truncate rounded-lg bg-background/70 px-2 py-1 text-[11px] font-medium text-text-main backdrop-blur-sm">
                      {IMAGE_CATEGORIES[category].label[locale]}
                    </span>
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      <AddPhotoSheet
        open={addSheetOpen}
        onOpenChange={setAddSheetOpen}
        onSelectCategory={handlePickCategory}
      />

      <PhotoActionSheet
        image={actionTarget}
        open={Boolean(actionTarget)}
        step={actionStep}
        onOpenChange={(open) => {
          if (!open) {
            setActionTarget(null)
            setActionStep('actions')
          }
        }}
        onStepChange={setActionStep}
        onSetCover={handleSetCover}
        onSelectCategory={handleSelectCategory}
        onRequestDelete={handleRequestDelete}
      />

      <PhotoDeleteDialog
        image={deleteTarget}
        open={Boolean(deleteTarget)}
        pending={deleting}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null)
        }}
        onConfirm={() => {
          void handleConfirmDelete()
        }}
      />
    </div>
  )
}

const ORDERED_FALLBACK_CATEGORY: ImageCategory = 'OUTRO'
