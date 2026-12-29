'use client'

import { useRef, useState } from 'react'
import { Upload, X, Star, GripVertical, ImageOff } from 'lucide-react'
import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import { sileo } from 'sileo'
import { useLocale, useTranslations } from 'next-intl'
import { resolveLocale } from '@/i18n/config'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface UploadedImage {
  id: string
  publicId: string
  url: string
  isCover: boolean
  alt: string | null
  order: number
  category?: ImageCategory
}

interface ImageUploaderProps {
  /** Cloudinary folder path, e.g. "properties/chiado" */
  folder: string
  /** Initial images from DB */
  initialImages: UploadedImage[]
  /** Max images allowed (default 10) */
  maxImages?: number
  /** POST endpoint to create DB record, e.g. "/api/properties/[id]/images" */
  saveImageUrl: string
  /** Base URL for PATCH/DELETE per image, e.g. "/api/properties/[id]/images" */
  imageBaseUrl: string
  /** Called after a category is successfully saved, so parent can sync state */
  onCategoryChanged?: (imageId: string, category: string) => void
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ImageUploader({
  folder,
  initialImages,
  maxImages = 10,
  saveImageUrl,
  imageBaseUrl,
  onCategoryChanged,
}: ImageUploaderProps) {
  const t = useTranslations('Dashboard.property.uploader')
  const locale = resolveLocale(useLocale())
  const [images, setImages] = useState<UploadedImage[]>(
    [...initialImages].sort((a, b) => a.order - b.order)
  )
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // ── Upload ──────────────────────────────────────────────────────────────────

  async function handleFiles(fileList: FileList) {
    const files = Array.from(fileList)
    if (images.length + files.length > maxImages) {
      setUploadError(t('maxImages', { max: maxImages }))
      return
    }
    setUploadError(null)

    for (const file of files) {
      await uploadSingleFile(file)
    }
  }

  async function uploadSingleFile(file: File) {
    setIsUploading(true)
    setUploadError(null)
    try {
      // 1. Upload to Cloudinary
      const formData = new FormData()
      formData.append('file', file)
      formData.append('folder', folder)

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      })
      const uploadData = await uploadRes.json()

      if (!uploadRes.ok || uploadData.error) {
        setUploadError(uploadData.error ?? t('uploadError'))
        return
      }

      const { publicId, url } = uploadData.data as { publicId: string; url: string }

      // 2. Save to DB
      const isFirst = images.length === 0
      const saveRes = await fetch(saveImageUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicId,
          url,
          order: images.length,
          isCover: isFirst,
        }),
      })
      const saveData = await saveRes.json()

      if (!saveRes.ok || saveData.error) {
        // Cloudinary upload succeeded but DB save failed — clean up
        await fetch('/api/upload/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ publicId }),
        })
        setUploadError(saveData.error ?? t('saveError'))
        return
      }

      setImages((prev) => [...prev, saveData.data as UploadedImage])
    } catch {
      setUploadError(t('connectionError'))
    } finally {
      setIsUploading(false)
    }
  }

  // ── Delete ──────────────────────────────────────────────────────────────────

  async function handleDelete(image: UploadedImage) {
    setUploadError(null)
    try {
      const res = await fetch(`${imageBaseUrl}/${image.id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json()
        setUploadError(data.error ?? t('deleteError'))
        return
      }
      const remaining = images.filter((i) => i.id !== image.id)
      // If deleted image was cover, promote next image
      if (image.isCover && remaining.length > 0) {
        await handleSetCover(remaining[0], remaining)
      } else {
        setImages(remaining)
      }
    } catch {
      setUploadError(t('deleteError'))
    }
  }

  // ── Cover ───────────────────────────────────────────────────────────────────

  async function handleSetCover(target: UploadedImage, currentImages?: UploadedImage[]) {
    setUploadError(null)
    const base = currentImages ?? images
    try {
      const res = await fetch(`${imageBaseUrl}/${target.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isCover: true }),
      })
      if (!res.ok) {
        const data = await res.json()
        setUploadError(data.error ?? t('coverError'))
        return
      }
      setImages(base.map((img) => ({ ...img, isCover: img.id === target.id })))
    } catch {
      setUploadError(t('coverError'))
    }
  }

  // ── Category ─────────────────────────────────────────────────────────────────

  async function handleCategoryChange(image: UploadedImage, category: ImageCategory) {
    const catPromise = async () => {
      const res = await fetch(`${imageBaseUrl}/${image.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category }),
      })
      if (!res.ok) throw new Error(t('categoryError'))
      setImages((prev) =>
        prev.map((img) => (img.id === image.id ? { ...img, category } : img))
      )
      onCategoryChanged?.(image.id, category)
    }
    sileo.promise(catPromise(), {
      loading: { title: t('saving') },
      success: { title: t('categorySaved'), description: IMAGE_CATEGORIES[category].label[locale] },
      error:   { title: t('categorySaveErrorTitle'), description: t('categorySaveErrorDesc') },
    })
  }

  // ── Reorder (drag & drop) ───────────────────────────────────────────────────

  function handleDragStart(index: number) {
    setDragIndex(index)
  }

  async function handleDrop(dropIndex: number) {
    if (dragIndex === null || dragIndex === dropIndex) {
      setDragIndex(null)
      return
    }
    const reordered = [...images]
    const [moved] = reordered.splice(dragIndex, 1)
    reordered.splice(dropIndex, 0, moved)
    const withOrder = reordered.map((img, i) => ({ ...img, order: i }))
    setImages(withOrder)
    setDragIndex(null)

    // Persist new orders
    await Promise.all(
      withOrder.map((img) =>
        fetch(`${imageBaseUrl}/${img.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order: img.order }),
        })
      )
    )
  }

  // ── Render ──────────────────────────────────────────────────────────────────

  const canUploadMore = images.length < maxImages && !isUploading

  return (
    <div className="space-y-6">
      {/* Drop zone */}
      {canUploadMore && (
        <div
          className={`border-2 border-dashed rounded-xl p-6 sm:p-10 text-center cursor-pointer transition-colors ${
            dragActive
              ? 'border-primary bg-primary/5'
              : 'border-line hover:border-primary/40 hover:bg-wash'
          }`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setDragActive(true)
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragActive(false)
            if (e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files)
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleFiles(e.target.files)
              e.target.value = ''
            }}
          />
          {isUploading ? (
            <div className="flex flex-col items-center gap-3 text-text-muted">
              <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
              <p className="text-sm font-medium">{t('uploading')}</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 text-text-muted select-none">
              <Upload size={32} className="text-text-muted" />
              <div>
                <p className="text-sm font-semibold text-text-main">
                  {t('dropTitle')}
                </p>
                <p className="text-xs mt-1">{t('dropHint', { max: maxImages })}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Error */}
      {uploadError && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3 text-sm text-red-400">
          {uploadError}
        </div>
      )}

      {/* Images grid */}
      {images.length > 0 && (
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-3">
            {t('imagesCount', { count: images.length })}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 [&>*]:min-w-0">
            {images.map((img, index) => {
              const catConfig = img.category ? IMAGE_CATEGORIES[img.category] : null
              return (
                <div
                  key={img.id}
                  draggable
                  onDragStart={() => handleDragStart(index)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDrop(index)}
                  className={`group relative min-w-0 rounded-xl overflow-hidden border-2 transition-all ${
                    img.isCover
                      ? 'border-primary'
                      : 'border-transparent hover:border-line'
                  } ${dragIndex === index ? 'opacity-50' : ''}`}
                >
                  {/* Image */}
                  <div className="aspect-[4/3] bg-wash cursor-grab active:cursor-grabbing">
                    {img.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={img.url}
                        alt={img.alt ?? ''}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageOff size={24} className="text-text-muted" />
                      </div>
                    )}
                  </div>

                  {/* Drag handle */}
                  <div className="absolute top-2 left-2 opacity-0 group-hover:opacity-100 transition-opacity bg-surface/80 rounded p-0.5">
                    <GripVertical size={14} className="text-text-muted" />
                  </div>

                  {/* Cover badge */}
                  {img.isCover && (
                    <div className="absolute top-2 right-2 bg-primary text-background text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                      <Star size={9} fill="white" />
                      {t('cover')}
                    </div>
                  )}

                  {/* Actions overlay */}
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-end justify-between p-2 gap-1">
                    {!img.isCover && (
                      <button
                        onClick={() => handleSetCover(img)}
                        title={t('setCover')}
                        className="opacity-0 group-hover:opacity-100 transition-opacity bg-surface text-text-main text-[10px] font-bold px-2 py-1 rounded-lg hover:bg-wash flex items-center gap-1"
                      >
                        <Star size={10} />
                        {t('cover')}
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(img)}
                      title={t('deleteImage')}
                      className="opacity-0 group-hover:opacity-100 transition-opacity ml-auto bg-red-600 text-text-main p-1.5 rounded-lg hover:bg-red-700"
                    >
                      <X size={12} />
                    </button>
                  </div>

                  {/* Category selector */}
                  <div className="px-2 py-1.5 bg-surface border-t border-line">
                    <select
                      value={img.category ?? 'OUTRO'}
                      onChange={(e) => handleCategoryChange(img, e.target.value as ImageCategory)}
                      className="w-full min-w-0 max-w-full text-[11px] text-text-main bg-wash border border-line rounded px-1.5 py-1 focus:ring-primary focus:border-primary outline-none cursor-pointer"
                      title={t('imageCategory')}
                    >
                      {Object.entries(IMAGE_CATEGORIES)
                        .sort(([, a], [, b]) => a.order - b.order)
                        .map(([key, cfg]) => (
                          <option key={key} value={key}>
                            {cfg.icon} {cfg.label[locale]}
                          </option>
                        ))}
                    </select>
                    {catConfig && (
                      <p className="text-[10px] text-text-muted mt-0.5 text-center">
                        {catConfig.icon} {catConfig.label[locale]}
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {images.length === 0 && !canUploadMore && (
        <p className="text-sm text-text-muted text-center">{t('noImages')}</p>
      )}
    </div>
  )
}
