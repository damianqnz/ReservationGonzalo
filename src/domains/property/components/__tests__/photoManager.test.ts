import {
  ORDERED_PHOTO_CATEGORIES,
  buildPhotoFilterChips,
  filterPhotos,
  normalizePhotoCategory,
  planPhotoDelete,
  reorderPhotos,
  resolveActiveFilter,
} from '@/domains/property/lib/photoManager'

const photos = [
  { id: 'p1', isCover: true, category: 'SALA' as const },
  { id: 'p2', isCover: false, category: 'QUARTO' as const },
  { id: 'p3', isCover: false, category: null },
]

describe('photo manager filters', () => {
  it('orders every category by display order', () => {
    expect(ORDERED_PHOTO_CATEGORIES[0]).toBe('SALA')
    expect(ORDERED_PHOTO_CATEGORIES[ORDERED_PHOTO_CATEGORIES.length - 1]).toBe('OUTRO')
    expect(ORDERED_PHOTO_CATEGORIES).toHaveLength(12)
  })

  it('treats missing or unknown categories as OUTRO', () => {
    expect(normalizePhotoCategory(undefined)).toBe('OUTRO')
    expect(normalizePhotoCategory(null)).toBe('OUTRO')
    expect(normalizePhotoCategory('SALA')).toBe('SALA')
  })

  it('builds chips with All first and only present categories in display order', () => {
    expect(
      buildPhotoFilterChips([
        { category: 'QUARTO' },
        { category: 'SALA' },
        { category: 'SALA' },
        { category: undefined },
      ]),
    ).toEqual([
      { category: 'ALL', count: 4 },
      { category: 'SALA', count: 2 },
      { category: 'QUARTO', count: 1 },
      { category: 'OUTRO', count: 1 },
    ])
  })

  it('builds only the All chip for an empty gallery', () => {
    expect(buildPhotoFilterChips([])).toEqual([{ category: 'ALL', count: 0 }])
  })

  it('filters by category keeping order and treats ALL as no filter', () => {
    expect(filterPhotos(photos, 'ALL').map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(filterPhotos(photos, 'SALA').map((p) => p.id)).toEqual(['p1'])
    expect(filterPhotos(photos, 'OUTRO').map((p) => p.id)).toEqual(['p3'])
    expect(filterPhotos(photos, 'PISCINA')).toEqual([])
  })

  it('falls back to All when the active category disappears', () => {
    expect(
      resolveActiveFilter('SALA', [
        { category: 'ALL', count: 2 },
        { category: 'QUARTO', count: 2 },
      ]),
    ).toBe('ALL')
    expect(
      resolveActiveFilter('QUARTO', [
        { category: 'ALL', count: 2 },
        { category: 'QUARTO', count: 2 },
      ]),
    ).toBe('QUARTO')
  })
})

describe('photo cover promotion and reorder', () => {
  it('promotes the first remaining photo when the cover is deleted', () => {
    expect(planPhotoDelete(photos, 'p1')).toEqual({
      remaining: [
        { id: 'p2', isCover: false, category: 'QUARTO' },
        { id: 'p3', isCover: false, category: null },
      ],
      promoteCoverId: 'p2',
    })
  })

  it('keeps the cover when another photo is deleted', () => {
    expect(planPhotoDelete(photos, 'p2')).toEqual({
      remaining: [
        { id: 'p1', isCover: true, category: 'SALA' },
        { id: 'p3', isCover: false, category: null },
      ],
      promoteCoverId: null,
    })
  })

  it('does not promote when the last photo is deleted', () => {
    expect(planPhotoDelete([{ id: 'p1', isCover: true }], 'p1')).toEqual({
      remaining: [],
      promoteCoverId: null,
    })
  })

  it('returns the same remaining photos for an unknown id', () => {
    const result = planPhotoDelete(photos, 'missing')
    expect(result.remaining.map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
    expect(result.promoteCoverId).toBeNull()
  })

  it('reorders photos by moving one item and ignores no-op or out-of-range moves', () => {
    expect(reorderPhotos(photos, 0, 2).map((p) => p.id)).toEqual(['p2', 'p3', 'p1'])
    expect(reorderPhotos(photos, 2, 0).map((p) => p.id)).toEqual(['p3', 'p1', 'p2'])
    expect(reorderPhotos(photos, 1, 1)).toBe(photos)
    expect(reorderPhotos(photos, -1, 1)).toBe(photos)
    expect(reorderPhotos(photos, 0, 3)).toBe(photos)
  })
})
