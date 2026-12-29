'use client'

import { useRef, useState } from 'react'
import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import { sileo } from 'sileo'
import { useLocale, useTranslations } from 'next-intl'
import { resolveLocale } from '@/i18n/config'
import PhotoManager from '@/domains/property/components/photos/PhotoManager'
import { planPhotoDelete } from '@/domains/property/lib/photoManager'
import { readPhotoError } from '@/domains/property/lib/photoApi'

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
}

interface UploadResult {
  image: UploadedImage | null
  error: string | null
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ImageUploader({
  folder,
  initialImages,
  maxImages = 10,
  saveImageUrl,
  imageBaseUrl,
}: ImageUploaderProps) {
  const t = useTranslations('Dashboard.photos')
  const locale = resolveLocale(useLocale())
  const [images, setImages] = useState<UploadedImage[]>(
    [...initialImages].sort((a, b) => a.order - b.order),
  )
  const [uploadingCount, setUploadingCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const addingRef = useRef(false)

  // ── Upload ──────────────────────────────────────────────────────────────────

  async function uploadOne(
    file: File,
    order: number,
    isCover: boolean,
  ): Promise<UploadResult> {
    try {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('folder', folder)

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      })
      const uploadData = (await uploadRes.json().catch(() => null)) as {
        data?: { publicId?: string; url?: string }
        error?: unknown
      } | null

      if (!uploadRes.ok || uploadData?.error) {
        const message =
          typeof uploadData?.error === 'string'
            ? uploadData.error
            : t('uploadError')
        return { image: null, error: message }
      }

      const publicId = uploadData?.data?.publicId
      const url = uploadData?.data?.url
      if (!publicId || !url) return { image: null, error: t('uploadError') }

      const saveRes = await fetch(saveImageUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicId,
          url,
          order,
          isCover,
        }),
      })
      const saveData = (await saveRes.json().catch(() => null)) as {
        data?: UploadedImage
        error?: unknown
      } | null

      if (!saveRes.ok || saveData?.error || !saveData?.data) {
        await fetch('/api/upload/delete', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ publicId }),
        })
        const message =
          typeof saveData?.error === 'string' ? saveData.error : t('saveError')
        return { image: null, error: message }
      }

      return { image: saveData.data, error: null }
    } catch {
      return { image: null, error: t('connectionError') }
    }
  }

  async function handleAddFiles(files: File[], category: ImageCategory) {
    if (addingRef.current) return
    if (images.length + files.length > maxImages) {
      setError(t('maxImages', { max: maxImages }))
      return
    }
    setError(null)
    addingRef.current = true
    try {
      await uploadBatch(files, category)
    } finally {
      addingRef.current = false
    }
  }

  async function uploadBatch(files: File[], category: ImageCategory) {
    let current = images

    for (const file of files) {
      setUploadingCount((count) => count + 1)
      try {
        const result = await uploadOne(
          file,
          current.length,
          current.length === 0,
        )
        if (!result.image) {
          setError(result.error ?? t('uploadError'))
          sileo.error({
            title: t('uploadErrorTitle'),
            description: t('tryAgain'),
          })
          continue
        }

        let saved = result.image
        const categoryRes = await fetch(`${imageBaseUrl}/${saved.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category }),
        }).catch(() => null)
        if (categoryRes?.ok) {
          saved = { ...saved, category }
          sileo.success({
            title: t('photoAdded'),
            description: IMAGE_CATEGORIES[category].label[locale],
          })
        } else {
          setError(
            categoryRes
              ? await readPhotoError(categoryRes, t('categoryError'))
              : t('connectionError'),
          )
          sileo.error({
            title: t('moveError'),
            description: t('categoryError'),
          })
        }

        current = [...current, saved]
        setImages(current)
      } finally {
        setUploadingCount((count) => Math.max(0, count - 1))
      }
    }
  }

  // ── Delete ──────────────────────────────────────────────────────────────────

  async function handleDelete(image: UploadedImage) {
    setError(null)
    try {
      const res = await fetch(`${imageBaseUrl}/${image.id}`, {
        method: 'DELETE',
      })
      if (!res.ok) {
        setError(await readPhotoError(res, t('deleteError')))
        sileo.error({ title: t('deleteError') })
        return
      }

      const { remaining, promoteCoverId } = planPhotoDelete(images, image.id)
      if (!promoteCoverId) {
        setImages(remaining)
        return
      }

      const promoteRes = await fetch(`${imageBaseUrl}/${promoteCoverId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isCover: true }),
      })
      if (promoteRes.ok) {
        setImages(
          remaining.map((img) => ({
            ...img,
            isCover: img.id === promoteCoverId,
          })),
        )
        return
      }

      setImages(remaining)
      setError(await readPhotoError(promoteRes, t('coverErrorDesc')))
      sileo.error({
        title: t('coverErrorTitle'),
        description: t('coverErrorDesc'),
      })
    } catch {
      setError(t('connectionError'))
      sileo.error({ title: t('deleteError') })
    }
  }

  // ── Cover ───────────────────────────────────────────────────────────────────

  async function handleSetCover(image: UploadedImage) {
    setError(null)
    try {
      const res = await fetch(`${imageBaseUrl}/${image.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isCover: true }),
      })
      if (!res.ok) {
        setError(await readPhotoError(res, t('coverErrorDesc')))
        sileo.error({
          title: t('coverErrorTitle'),
          description: t('coverErrorDesc'),
        })
        return
      }
      setImages((prev) =>
        prev.map((img) => ({ ...img, isCover: img.id === image.id })),
      )
      sileo.success({ title: t('coverSet') })
    } catch {
      setError(t('connectionError'))
      sileo.error({
        title: t('coverErrorTitle'),
        description: t('coverErrorDesc'),
      })
    }
  }

  // ── Category ────────────────────────────────────────────────────────────────

  async function handleMove(image: UploadedImage, category: ImageCategory) {
    setError(null)
    try {
      const res = await fetch(`${imageBaseUrl}/${image.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category }),
      })
      if (!res.ok) {
        setError(await readPhotoError(res, t('categoryError')))
        sileo.error({
          title: t('moveError'),
          description: t('categoryError'),
        })
        return
      }
      setImages((prev) =>
        prev.map((img) =>
          img.id === image.id ? { ...img, category } : img,
        ),
      )
      sileo.success({
        title: t('moved'),
        description: IMAGE_CATEGORIES[category].label[locale],
      })
    } catch {
      setError(t('connectionError'))
      sileo.error({
        title: t('moveError'),
        description: t('categoryError'),
      })
    }
  }

  // ── Reorder (desktop drag & drop) ───────────────────────────────────────────

  async function handleReorder(ordered: UploadedImage[]) {
    setError(null)
    const previous = images
    const withOrder = ordered.map((img, index) => ({ ...img, order: index }))
    setImages(withOrder)
    try {
      const results = await Promise.all(
        withOrder.map((img) =>
          fetch(`${imageBaseUrl}/${img.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: img.order }),
          }),
        ),
      )
      if (results.some((res) => !res.ok)) {
        setImages(previous)
        setError(t('reorderError'))
        sileo.error({ title: t('reorderError') })
      }
    } catch {
      setImages(previous)
      setError(t('connectionError'))
      sileo.error({ title: t('reorderError') })
    }
  }

  return (
    <PhotoManager
      images={images}
      emptyHint={t('emptyRoomHint')}
      uploadingCount={uploadingCount}
      error={error}
      onDismissError={() => setError(null)}
      onAddFiles={handleAddFiles}
      onSetCover={handleSetCover}
      onMoveCategory={handleMove}
      onDelete={handleDelete}
      onReorder={handleReorder}
      maxImages={maxImages}
      defaultDropCategory="OUTRO"
    />
  )
}
