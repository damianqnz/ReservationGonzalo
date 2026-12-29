'use client'

import { useRef, useState, useMemo, useSyncExternalStore } from 'react'
import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import { sileo } from 'sileo'
import { Star, X, Upload, ImageOff, ChevronDown } from 'lucide-react'
import { type UploadedImage } from '@/domains/property/components/ImageUploader'
import { useLocale, useTranslations } from 'next-intl'
import { resolveLocale } from '@/i18n/config'

// ─── Constants ────────────────────────────────────────────────────────────────

const TIP_KEY = 'category-tip-dismissed'

const ORDERED_CATEGORIES = Object.entries(IMAGE_CATEGORIES)
  .sort(([, a], [, b]) => a.order - b.order)
  .map(([key]) => key as ImageCategory)

const subscribeNoop = () => () => {}

function getTipDismissedSnapshot() {
  return localStorage.getItem(TIP_KEY) === '1'
}

function getTipDismissedServerSnapshot() {
  return true
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  propertyId:    string
  propertySlug:  string
  initialImages: UploadedImage[]
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ImagesClient({ propertyId, propertySlug, initialImages }: Props) {
  const t = useTranslations('Dashboard.property.images')
  const tCommon = useTranslations('Dashboard.common')
  const locale = resolveLocale(useLocale())
  const [images,       setImages]       = useState<UploadedImage[]>(initialImages)
  const storedTipDismissed = useSyncExternalStore(
    subscribeNoop,
    getTipDismissedSnapshot,
    getTipDismissedServerSnapshot,
  )
  const [tipDismissedLocally, setTipDismissedLocally] = useState(false)
  const tipDismissed = storedTipDismissed || tipDismissedLocally
  const [expanded,     setExpanded]     = useState<Partial<Record<ImageCategory, boolean>>>(() => {
    const cats = new Set(initialImages.map(img => img.category ?? 'OUTRO'))
    const init: Partial<Record<ImageCategory, boolean>> = {}
    for (const cat of ORDERED_CATEGORIES) init[cat] = cats.has(cat)
    return init
  })
  const [activeCat,  setActiveCat]  = useState<ImageCategory | null>(null)
  const [uploadingCat, setUploadingCat] = useState<ImageCategory | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ── Derived ──────────────────────────────────────────────────────────────────

  const grouped = useMemo(() => {
    const map = Object.fromEntries(ORDERED_CATEGORIES.map(c => [c, [] as UploadedImage[]])) as Record<ImageCategory, UploadedImage[]>
    for (const img of images) {
      const cat = (img.category ?? 'OUTRO') as ImageCategory
      map[cat].push(img)
    }
    return map
  }, [images])

  const filledSections = ORDERED_CATEGORIES.filter(cat => grouped[cat].length > 0).length
  const hasUncategorized = images.some(img => !img.category || img.category === 'OUTRO')

  function progressText(n: number): string {
    if (n === 0) return t('progress0')
    if (n <= 4)  return t('progress1')
    if (n <= 8)  return t('progress2')
    return t('progress3')
  }

  // ── Upload ────────────────────────────────────────────────────────────────

  function openFilePicker(cat: ImageCategory) {
    setActiveCat(cat)
    setExpanded(prev => ({ ...prev, [cat]: true }))
    fileInputRef.current?.click()
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files?.length && activeCat) {
      uploadFiles(Array.from(e.target.files), activeCat)
    }
    e.target.value = ''
  }

  function uploadFiles(files: File[], category: ImageCategory) {
    setActiveCat(null)
    for (const file of files) uploadOne(file, category)
  }

  function uploadOne(file: File, category: ImageCategory) {
    setUploadingCat(category)

    const run = async () => {
      const form = new FormData()
      form.append('file', file)
      form.append('folder', `properties/${propertySlug}`)

      const upRes  = await fetch('/api/upload', { method: 'POST', body: form })
      const upData = await upRes.json()
      if (!upRes.ok || upData.error) throw new Error(upData.error ?? t('uploadError'))

      const { publicId, url } = upData.data as { publicId: string; url: string }

      const isFirst = images.length === 0
      const saveRes  = await fetch(`/api/properties/${propertyId}/images`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicId, url, order: images.length, isCover: isFirst, category }),
      })
      const saveData = await saveRes.json()
      if (!saveRes.ok || saveData.error) {
        await fetch('/api/upload/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ publicId }),
        })
        throw new Error(saveData.error ?? t('saveError'))
      }

      const saved = saveData.data as UploadedImage
      setImages(prev => [...prev, { ...saved, url }])
      return saved
    }

    sileo.promise(run(), {
      loading: { title: t('uploadingToast') },
      success: { title: t('photoAdded'), description: IMAGE_CATEGORIES[category].label[locale] },
      error:   { title: t('uploadErrorTitle'), description: t('tryAgain') },
    }).finally(() => setUploadingCat(null))
  }

  // ── Cover ─────────────────────────────────────────────────────────────────

  function handleSetCover(imageId: string) {
    sileo.promise(
      (async () => {
        const res = await fetch(`/api/properties/${propertyId}/images/${imageId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isCover: true }),
        })
        if (!res.ok) throw new Error()
        setImages(prev => prev.map(img => ({ ...img, isCover: img.id === imageId })))
      })(),
      {
        loading: { title: t('settingCover') },
        success: { title: t('coverSet') },
        error:   { title: t('coverErrorTitle'), description: t('coverErrorDesc') },
      }
    )
  }

  // ── Move category ──────────────────────────────────────────────────────────

  async function handleMove(imageId: string, newCat: ImageCategory) {
    const res = await fetch(`/api/properties/${propertyId}/images/${imageId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category: newCat }),
    })
    if (!res.ok) { sileo.error({ title: t('moveError') }); return }
    setImages(prev => prev.map(img => img.id === imageId ? { ...img, category: newCat } : img))
    sileo.success({
      title: t('moved'),
      description: `${IMAGE_CATEGORIES[newCat].icon} ${IMAGE_CATEGORIES[newCat].label[locale]}`,
    })
  }

  // ── Delete ─────────────────────────────────────────────────────────────────

  async function handleDelete(imageId: string) {
    const res = await fetch(`/api/properties/${propertyId}/images/${imageId}`, { method: 'DELETE' })
    if (!res.ok) { sileo.error({ title: t('deleteError') }); return }
    const remaining = images.filter(img => img.id !== imageId)
    const deleted   = images.find(img => img.id === imageId)
    if (deleted?.isCover && remaining.length > 0) {
      await fetch(`/api/properties/${propertyId}/images/${remaining[0].id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isCover: true }),
      })
      setImages(remaining.map((img, i) => ({ ...img, isCover: i === 0 })))
    } else {
      setImages(remaining)
    }
  }

  // ── Drag-and-drop for section upload zone ──────────────────────────────────

  function handleSectionDrop(e: React.DragEvent, cat: ImageCategory) {
    e.preventDefault()
    if (e.dataTransfer.files.length > 0) uploadFiles(Array.from(e.dataTransfer.files), cat)
  }

  // ── Tip ───────────────────────────────────────────────────────────────────

  function dismissTip() {
    localStorage.setItem(TIP_KEY, '1')
    setTipDismissedLocally(true)
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-5">

      {/* ── Summary line ── */}
      {images.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap text-xs text-text-muted">
          <span className="font-semibold text-text-main">
            {t('photosCount', { count: images.length })}
          </span>
          {ORDERED_CATEGORIES.filter(cat => grouped[cat].length > 0).map(cat => (
            <span key={cat} className="flex items-center gap-1">
              <span className="text-text-muted">·</span>
              <span>{IMAGE_CATEGORIES[cat].icon} {IMAGE_CATEGORIES[cat].label[locale]} ({grouped[cat].length})</span>
            </span>
          ))}
        </div>
      )}

      {/* ── Tip banner ── */}
      {!tipDismissed && hasUncategorized && images.length > 0 && (
        <div className="flex items-start gap-3 bg-blue-500/10 border border-blue-500/30 rounded-xl px-4 py-3">
          <span className="text-lg mt-0.5">💡</span>
          <p className="text-sm text-blue-400 flex-1 min-w-0 break-words">
            {t('tip')}
          </p>
          <button type="button" onClick={dismissTip} aria-label={tCommon('close')}
            className="text-blue-400 hover:text-blue-400 transition-colors shrink-0 p-0.5">
            <X size={16} />
          </button>
        </div>
      )}

      {/* ── Progress ── */}
      <div className="bg-surface rounded-2xl border border-line shadow-sm px-5 py-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold text-text-main min-w-0">
            {t('sections')} <span className="text-primary">{filledSections}</span> / {ORDERED_CATEGORIES.length}
          </span>
          <span className="text-text-muted text-xs min-w-0 break-words">{progressText(filledSections)}</span>
        </div>
        <div className="h-2 bg-wash rounded-full overflow-hidden">
          <div
            className="h-full bg-primary rounded-full transition-all duration-500"
            style={{ width: `${(filledSections / ORDERED_CATEGORIES.length) * 100}%` }}
          />
        </div>
      </div>

      {/* ── Empty state (no images at all) ── */}
      {images.length === 0 && (
        <div
          className="bg-surface rounded-2xl border-2 border-dashed border-line p-6 sm:p-12 text-center cursor-pointer hover:border-primary/40 hover:bg-wash transition-colors"
          onClick={() => openFilePicker('SALA')}
          onDragOver={e => e.preventDefault()}
          onDrop={e => handleSectionDrop(e, 'SALA')}
        >
          <div className="flex flex-col items-center gap-3 text-text-muted">
            <Upload size={40} className="text-text-muted" />
            <div>
              <p className="text-base font-semibold text-text-main">
                {t('emptyTitle')}
              </p>
              <p className="text-sm mt-1">{t('emptySubtitle')}</p>
            </div>
            <button
              type="button"
              className="mt-2 flex items-center gap-2 px-5 py-2.5 bg-primary text-background rounded-xl text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              <Upload size={16} />
              {t('addFirst')}
            </button>
          </div>
        </div>
      )}

      {/* ── Category sections ── */}
      {ORDERED_CATEGORIES.map(cat => {
        const cfg   = IMAGE_CATEGORIES[cat]
        const imgs  = grouped[cat]
        const count = imgs.length
        const open  = expanded[cat] ?? false
        const isUploading = uploadingCat === cat

        return (
          <div key={cat} className="bg-surface rounded-2xl border border-line shadow-sm overflow-hidden">

            {/* Section header */}
            <button
              type="button"
              className="w-full flex items-center justify-between gap-3 px-4 sm:px-5 py-4 hover:bg-wash transition-colors"
              onClick={() => setExpanded(prev => ({ ...prev, [cat]: !open }))}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xl shrink-0">{cfg.icon}</span>
                <span className="text-sm font-bold text-text-main truncate">{cfg.label[locale]}</span>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full shrink-0 ${
                  count > 0
                    ? 'bg-green-500/15 text-green-400'
                    : 'bg-wash text-text-muted'
                }`}>
                  {t('photosCount', { count })}
                </span>
              </div>
              <ChevronDown
                size={18}
                className={`shrink-0 text-text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
              />
            </button>

            {/* Section body */}
            {open && (
              <div className="border-t border-line px-4 sm:px-5 pb-5 pt-4 space-y-4 min-w-0">

                {/* Image grid */}
                {imgs.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 [&>*]:min-w-0">
                    {imgs.map(img => (
                      <ImageCard
                        key={img.id}
                        image={img}
                        currentCategory={cat}
                        onSetCover={() => handleSetCover(img.id)}
                        onMove={newCat => handleMove(img.id, newCat)}
                        onDelete={() => handleDelete(img.id)}
                      />
                    ))}
                  </div>
                )}

                {/* Upload zone */}
                <div
                  className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${
                    isUploading
                      ? 'border-primary/30 bg-primary/5'
                      : 'border-line hover:border-primary/40 hover:bg-wash'
                  }`}
                  onClick={() => !isUploading && openFilePicker(cat)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => handleSectionDrop(e, cat)}
                >
                  {isUploading ? (
                    <div className="flex items-center justify-center gap-2 text-sm text-primary">
                      <div className="w-4 h-4 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
                      {t('uploading')}
                    </div>
                  ) : (
                    <div className="flex items-center justify-center gap-2 text-text-muted select-none">
                      <Upload size={16} className="text-text-muted" />
                      <span className="text-xs break-words">
                        {t('clickOrDrag', { category: cfg.label[locale] }).split(cfg.label[locale])[0]}<strong>{cfg.label[locale]}</strong>{t('clickOrDrag', { category: cfg.label[locale] }).split(cfg.label[locale])[1] ?? ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )
      })}

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />
    </div>
  )
}

// ─── ImageCard ────────────────────────────────────────────────────────────────

function ImageCard({
  image,
  currentCategory,
  onSetCover,
  onMove,
  onDelete,
}: {
  image:           UploadedImage
  currentCategory: ImageCategory
  onSetCover:      () => void
  onMove:          (cat: ImageCategory) => void
  onDelete:        () => void
}) {
  const t = useTranslations('Dashboard.property.images')
  const locale = resolveLocale(useLocale())
  return (
    <div className="group relative min-w-0 rounded-xl overflow-hidden border-2 border-transparent hover:border-line transition-all aspect-[4/3] bg-wash">

      {/* Image */}
      {image.url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image.url} alt={image.alt ?? ''} className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center">
          <ImageOff size={24} className="text-text-muted" />
        </div>
      )}

      {/* Cover badge */}
      {image.isCover && (
        <div className="absolute top-2 left-2 bg-primary text-background text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
          <Star size={9} fill="white" />
          {t('cover')}
        </div>
      )}

      {/* Hover overlay */}
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors duration-150" />

      {/* Action buttons */}
      <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-150 flex flex-col items-end justify-between p-2">

        {/* Top-right: delete */}
        <button
          type="button"
          onClick={onDelete}
          className="bg-red-600 text-text-main p-1.5 rounded-lg hover:bg-red-700 transition-colors"
          title={t('delete')}
          aria-label={t('delete')}
        >
          <X size={12} />
        </button>

        {/* Bottom: star + move select */}
        <div className="w-full flex items-center gap-1.5">
          {!image.isCover && (
            <button
              type="button"
              onClick={onSetCover}
              className="shrink-0 bg-surface text-text-main text-[10px] font-bold px-2 py-1 rounded-lg hover:bg-wash flex items-center gap-1 transition-colors"
              title={t('setCover')}
            >
              <Star size={10} />
              {t('cover')}
            </button>
          )}
          <select
            value={currentCategory}
            onChange={e => onMove(e.target.value as ImageCategory)}
            onClick={e => e.stopPropagation()}
            className="flex-1 min-w-0 max-w-full text-[10px] bg-surface/90 border border-line rounded-lg px-1.5 py-1 text-text-main outline-none cursor-pointer truncate"
            title={t('moveCategory')}
          >
            {ORDERED_CATEGORIES.map(cat => (
              <option key={cat} value={cat}>
                {IMAGE_CATEGORIES[cat].icon} {IMAGE_CATEGORIES[cat].label[locale]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  )
}
