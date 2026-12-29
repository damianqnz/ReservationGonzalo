'use client'

import { useState } from 'react'
import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import { sileo } from 'sileo'
import { useLocale, useTranslations } from 'next-intl'
import { resolveLocale } from '@/i18n/config'
import { type UploadedImage } from '@/domains/property/components/ImageUploader'
import PhotoManager from '@/domains/property/components/photos/PhotoManager'
import { planPhotoDelete } from '@/domains/property/lib/photoManager'
import { readPhotoError } from '@/domains/property/lib/photoApi'

interface Props {
  propertyId: string
  propertySlug: string
  initialImages: UploadedImage[]
}

interface UploadResult {
  image: UploadedImage | null
  error: string | null
}

export default function ImagesClient({
  propertyId,
  propertySlug,
  initialImages,
}: Props) {
  const t = useTranslations('Dashboard.photos')
  const locale = resolveLocale(useLocale())
  const [images, setImages] = useState<UploadedImage[]>(initialImages)
  const [uploadingCount, setUploadingCount] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // ── Upload ────────────────────────────────────────────────────────────────

  async function uploadOne(
    file: File,
    category: ImageCategory,
    order: number,
    isCover: boolean,
  ): Promise<UploadResult> {
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('folder', `properties/${propertySlug}`)

      const upRes = await fetch('/api/upload', { method: 'POST', body: form })
      const upData = (await upRes.json().catch(() => null)) as {
        data?: { publicId?: string; url?: string }
        error?: unknown
      } | null

      if (!upRes.ok || upData?.error) {
        const message =
          typeof upData?.error === 'string' ? upData.error : t('uploadError')
        return { image: null, error: message }
      }

      const publicId = upData?.data?.publicId
      const url = upData?.data?.url
      if (!publicId || !url) return { image: null, error: t('uploadError') }

      const saveRes = await fetch(`/api/properties/${propertyId}/images`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          publicId,
          url,
          order,
          isCover,
          category,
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

      return { image: { ...saveData.data, url }, error: null }
    } catch {
      return { image: null, error: t('connectionError') }
    }
  }

  async function handleAddFiles(files: File[], category: ImageCategory) {
    setError(null)
    let current = images
    for (const file of files) {
      setUploadingCount((count) => count + 1)
      try {
        const result = await uploadOne(
          file,
          category,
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
        current = [...current, result.image]
        setImages(current)
        sileo.success({
          title: t('photoAdded'),
          description: IMAGE_CATEGORIES[category].label[locale],
        })
      } finally {
        setUploadingCount((count) => Math.max(0, count - 1))
      }
    }
  }

  // ── Cover ─────────────────────────────────────────────────────────────────

  async function handleSetCover(image: UploadedImage) {
    setError(null)
    try {
      const res = await fetch(
        `/api/properties/${propertyId}/images/${image.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isCover: true }),
        },
      )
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

  // ── Move category ──────────────────────────────────────────────────────────

  async function handleMove(image: UploadedImage, newCategory: ImageCategory) {
    setError(null)
    try {
      const res = await fetch(
        `/api/properties/${propertyId}/images/${image.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category: newCategory }),
        },
      )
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
          img.id === image.id ? { ...img, category: newCategory } : img,
        ),
      )
      sileo.success({
        title: t('moved'),
        description: IMAGE_CATEGORIES[newCategory].label[locale],
      })
    } catch {
      setError(t('connectionError'))
      sileo.error({
        title: t('moveError'),
        description: t('categoryError'),
      })
    }
  }

  // ── Delete ────────────────────────────────────────────────────────────────

  async function handleDelete(image: UploadedImage) {
    setError(null)
    try {
      const res = await fetch(
        `/api/properties/${propertyId}/images/${image.id}`,
        { method: 'DELETE' },
      )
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

      const promoteRes = await fetch(
        `/api/properties/${propertyId}/images/${promoteCoverId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isCover: true }),
        },
      )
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

  return (
    <PhotoManager
      images={images}
      emptyHint={t('emptyPropertyHint')}
      uploadingCount={uploadingCount}
      error={error}
      onDismissError={() => setError(null)}
      onAddFiles={handleAddFiles}
      onSetCover={handleSetCover}
      onMoveCategory={handleMove}
      onDelete={handleDelete}
      defaultDropCategory="SALA"
    />
  )
}
