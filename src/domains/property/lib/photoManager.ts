import type { ImageCategory } from '@/generated/prisma/enums'
import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'

export type PhotoCategoryFilter = ImageCategory | 'ALL'

export const ORDERED_PHOTO_CATEGORIES: ImageCategory[] = Object.entries(IMAGE_CATEGORIES)
  .sort(([, a], [, b]) => a.order - b.order)
  .map(([key]) => key as ImageCategory)

export interface PhotoFilterChip {
  category: PhotoCategoryFilter
  count: number
}

/** Missing or unknown categories are treated as OUTRO, matching the DB default. */
export function normalizePhotoCategory(
  category: ImageCategory | undefined | null,
): ImageCategory {
  if (category && category in IMAGE_CATEGORIES) return category
  return 'OUTRO'
}

/**
 * Compact filter chips: All first, then only categories that currently have
 * photos, in the shared display order.
 */
export function buildPhotoFilterChips(
  images: ReadonlyArray<{ category?: ImageCategory | null }>,
): PhotoFilterChip[] {
  const counts = new Map<ImageCategory, number>()
  for (const image of images) {
    const category = normalizePhotoCategory(image.category)
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }

  const chips: PhotoFilterChip[] = [{ category: 'ALL', count: images.length }]
  for (const category of ORDERED_PHOTO_CATEGORIES) {
    const count = counts.get(category)
    if (count) chips.push({ category, count })
  }
  return chips
}

export function filterPhotos<T extends { category?: ImageCategory | null }>(
  images: T[],
  filter: PhotoCategoryFilter,
): T[] {
  if (filter === 'ALL') return images
  return images.filter((image) => normalizePhotoCategory(image.category) === filter)
}

/** Keeps a filter only while that category still has photos. */
export function resolveActiveFilter(
  active: PhotoCategoryFilter,
  chips: ReadonlyArray<PhotoFilterChip>,
): PhotoCategoryFilter {
  return chips.some((chip) => chip.category === active) ? active : 'ALL'
}

export interface DeletablePhoto {
  id: string
  isCover: boolean
}

/**
 * After deleting a photo, promotes the first remaining photo when the deleted
 * one was the cover. Returns the id to PATCH, if any.
 */
export function planPhotoDelete<T extends DeletablePhoto>(
  images: T[],
  imageId: string,
): { remaining: T[]; promoteCoverId: string | null } {
  const deleted = images.find((image) => image.id === imageId)
  const remaining = images.filter((image) => image.id !== imageId)
  const promoteCoverId =
    deleted?.isCover && remaining.length > 0 ? remaining[0].id : null
  return { remaining, promoteCoverId }
}

export function reorderPhotos<T>(images: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= images.length ||
    toIndex >= images.length
  ) {
    return images
  }
  const next = [...images]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}
