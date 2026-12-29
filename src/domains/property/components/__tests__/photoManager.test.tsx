import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'
import pt from '../../../../../messages/pt.json'

const mockCatalogs: Record<string, typeof en> = { en, es, pt }
const mockLocale = 'en'

jest.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: (namespace?: string) => (key: string, vars?: Record<string, unknown>) => {
    const path = namespace ? `${namespace}.${key}` : key
    const value = path.split('.').reduce<unknown>((node, part) => {
      if (node && typeof node === 'object' && part in node) {
        return (node as Record<string, unknown>)[part]
      }
      return undefined
    }, mockCatalogs[mockLocale])

    if (typeof value !== 'string') return path
    return value
      .replace(
        /\{(\w+), plural, =1 \{([^}]*)\} other \{([^}]*)\}/g,
        (_match, name: string, one: string, other: string) => {
          const count = Number(vars?.[name] ?? 0)
          return (count === 1 ? one : other).replace(/#/g, String(count))
        },
      )
      .replace(/\{(\w+)\}/g, (match, name: string) =>
        vars && name in vars ? String(vars[name]) : match,
      )
  },
}))

jest.mock('sileo', () => ({
  sileo: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    promise: jest.fn((promise: Promise<unknown>) => promise),
  },
}))

import { IMAGE_CATEGORIES } from '@/shared/utils/imageCategories'
import ImagesClient from '@/domains/property/components/ImagesClient'
import ImageUploader from '@/domains/property/components/ImageUploader'
import PhotoManager from '@/domains/property/components/photos/PhotoManager'
import {
  AddPhotoSheet,
  PhotoActionSheet,
  PhotoDeleteDialog,
} from '@/domains/property/components/photos/PhotoSheets'

const sala = {
  id: 'img-1',
  publicId: 'pub-1',
  url: '/sala.webp',
  isCover: true,
  alt: 'Living room',
  order: 0,
  category: 'SALA' as const,
}
const kitchen = {
  id: 'img-2',
  publicId: 'pub-2',
  url: '/kitchen.webp',
  isCover: false,
  alt: 'Kitchen',
  order: 1,
  category: 'COZINHA' as const,
}

function render(node: React.ReactNode): string {
  return renderToStaticMarkup(node).replaceAll('&amp;', '&').replaceAll('&gt;', '>')
}

function hasKey(catalog: unknown, path: string): boolean {
  let node: unknown = catalog
  for (const part of path.split('.')) {
    if (!node || typeof node !== 'object' || !(part in node)) return false
    node = (node as Record<string, unknown>)[part]
  }
  return true
}

describe('photo manager gallery (T1 S1-S4)', () => {
  it('removes the old upload subtitles and retires the old photo message namespaces', () => {
    const pages = [
      'src/app/dashboard/properties/[id]/images/page.tsx',
      'src/app/dashboard/properties/[id]/rooms/[roomId]/images/page.tsx',
    ]
    for (const page of pages) {
      expect(readFileSync(join(process.cwd(), page), 'utf8')).not.toContain('imagesSubtitle')
    }

    for (const catalog of [en, es, pt]) {
      expect(hasKey(catalog, 'Dashboard.properties.imagesSubtitle')).toBe(false)
      expect(hasKey(catalog, 'Dashboard.rooms.imagesSubtitle')).toBe(false)
      expect(hasKey(catalog, 'Dashboard.property.images')).toBe(false)
      expect(hasKey(catalog, 'Dashboard.property.uploader')).toBe(false)
      expect(hasKey(catalog, 'Dashboard.photos.addPhoto')).toBe(true)
    }
  })

  it('renders one photo grid with compact contained category filters and no old accordion or progress', () => {
    const html = render(
      <ImagesClient propertyId="prop-1" propertySlug="casa" initialImages={[sala, kitchen]} />,
    )

    expect(html).toContain('grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 [&>*]:min-w-0')
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('shrink-0')
    expect(html).toContain('/sala.webp')
    expect(html).toContain('/kitchen.webp')
    expect(html).toContain('All')
    expect(html).toContain('Living Room')
    expect(html).toContain('Kitchen')
    expect(html).toContain('>Cover<')
    expect(html).not.toContain('border-dashed')
    expect(html).not.toContain('Click or drag')
    expect(html).not.toContain('Sections with photos')
    expect(html).not.toContain('progress0')
    expect(html).not.toContain('clickOrDrag')
    expect((html.match(/Add photos/g) ?? []).length).toBe(1)
  })

  it('exposes always-visible touch-friendly actions for every photo', () => {
    const html = render(
      <ImagesClient propertyId="prop-1" propertySlug="casa" initialImages={[sala, kitchen]} />,
    )

    expect(html).toContain('aria-label="Photo 1 actions"')
    expect(html).toContain('aria-label="Photo 2 actions"')
    expect(html).not.toContain('opacity-0')
    expect(html).toContain('min-h-11')
    expect(html).not.toContain('<select')
  })

  it('shows a clean empty state with one add button and no dashed dropzone', () => {
    const html = render(
      <ImagesClient propertyId="prop-1" propertySlug="casa" initialImages={[]} />,
    )

    expect(html).toContain('p-6 sm:p-12')
    expect(html).toContain('No photos yet')
    expect(html).toContain('Add the first photo of the property.')
    expect((html.match(/Add photos/g) ?? []).length).toBe(1)
    expect(html).not.toContain('border-dashed')
    expect(html).not.toContain('Click or drag')
  })

  it('gives room photos the same gallery, filters and visible actions', () => {
    const html = render(
      <ImageUploader
        folder="properties/casa/rooms/room-1"
        initialImages={[sala, kitchen]}
        saveImageUrl="/api/rooms/room-1/images"
        imageBaseUrl="/api/rooms/room-1/images"
        maxImages={10}
      />,
    )

    expect(html).toContain('grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 [&>*]:min-w-0')
    expect(html).toContain('aria-label="Photo 1 actions"')
    expect(html).toContain('aria-label="Photo 2 actions"')
    expect(html).not.toContain('opacity-0')
    expect(html).not.toContain('border-dashed')
    expect(html).not.toContain('Drag images here')
    expect((html.match(/Add photos/g) ?? []).length).toBe(1)
  })

  it('disables adding room photos at the max and explains the limit', () => {
    const html = render(
      <ImageUploader
        folder="properties/casa/rooms/room-1"
        initialImages={[sala]}
        saveImageUrl="/api/rooms/room-1/images"
        imageBaseUrl="/api/rooms/room-1/images"
        maxImages={1}
      />,
    )

    expect(html).toContain('Limit of 1 photos reached.')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>)[\s\S])*Add photos/)
  })
})

describe('category filters on a phone (S6)', () => {
  const everyCategory = (Object.keys(IMAGE_CATEGORIES) as (keyof typeof IMAGE_CATEGORIES)[]).map(
    (category, order) => ({ ...sala, id: `img-${category}`, isCover: order === 0, order, category }),
  )

  it('wraps all category chips onto rows without any horizontal scroller', () => {
    const html = render(
      <ImagesClient propertyId="prop-1" propertySlug="casa" initialImages={everyCategory} />,
    )
    const group = /<div role="group"[^>]*>/.exec(html)?.[0] ?? ''
    const chips = html.match(/<button[^>]*aria-pressed="(?:true|false)"[^>]*>/g) ?? []

    expect(group).toMatch(/class="[^"]*\bflex-wrap\b/)
    expect(group).not.toMatch(/overflow|touch-|overscroll|-mx-|\bw-max\b/)
    expect(html).not.toContain('w-max')
    expect(chips).toHaveLength(everyCategory.length + 1)
    for (const chip of chips) {
      expect(chip).toContain('min-h-11')
      expect(chip).toContain('min-w-11')
    }
  })
})

describe('photo sheets and dialogs (T1 S3-S4)', () => {
  it('opens Radix action sheet with cover, category and delete actions above the tab bar', () => {
    const html = render(
      <PhotoActionSheet
        image={kitchen}
        open
        step="actions"
        onOpenChange={() => {}}
        onStepChange={() => {}}
        onSetCover={() => {}}
        onSelectCategory={() => {}}
        onRequestDelete={() => {}}
      />,
    )

    expect(html).toContain('role="dialog"')
    expect(html).toContain('Photo options')
    expect(html).toContain('Set as cover')
    expect(html).toContain('Change category')
    expect(html).toContain('Delete photo')
    expect(html).toContain('z-[60]')
    expect(html).toContain('z-[70]')
    expect(html).toContain('pb-[calc(1rem+env(safe-area-inset-bottom,0px))]')
    expect(html).toContain('max-h-[85dvh]')
  })

  it('marks the current cover and shows the category step inside the sheet', () => {
    const cover = render(
      <PhotoActionSheet
        image={sala}
        open
        step="actions"
        onOpenChange={() => {}}
        onStepChange={() => {}}
        onSetCover={() => {}}
        onSelectCategory={() => {}}
        onRequestDelete={() => {}}
      />,
    )
    expect(cover).toContain('Current cover')
    expect(cover).toContain('disabled=""')

    const categories = render(
      <PhotoActionSheet
        image={sala}
        open
        step="category"
        onOpenChange={() => {}}
        onStepChange={() => {}}
        onSetCover={() => {}}
        onSelectCategory={() => {}}
        onRequestDelete={() => {}}
      />,
    )
    expect(categories).toContain('Choose category')
    expect(categories).toContain('Living Room')
    expect(categories).toContain('Kitchen')
    expect(categories).toContain('Other')
  })

  it('adds photos through one category sheet', () => {
    const html = render(
      <AddPhotoSheet open onOpenChange={() => {}} onSelectCategory={() => {}} />,
    )

    expect(html).toContain('role="dialog"')
    expect(html).toContain('Choose a category for the new photos.')
    expect(html).toContain('Living Room')
    expect(html).toContain('Other')
    expect(html).toContain('pb-[calc(1rem+env(safe-area-inset-bottom,0px))]')
  })

  it('asks for confirmation before deleting a photo', () => {
    const html = render(
      <PhotoDeleteDialog
        image={sala}
        open
        pending={false}
        onOpenChange={() => {}}
        onConfirm={() => {}}
      />,
    )

    expect(html).toContain('role="dialog"')
    expect(html).toContain('Delete this photo?')
    expect(html).toContain('This cannot be undone.')
    expect(html).toContain('Cancel')
    expect(html).toContain('Delete')
    expect(html).toContain('z-[60]')
    expect(html).toContain('z-[70]')

    const pending = render(
      <PhotoDeleteDialog
        image={sala}
        open
        pending
        onOpenChange={() => {}}
        onConfirm={() => {}}
      />,
    )
    expect(pending).toContain('Deleting…')
  })

  it('shows upload progress and action errors visibly', () => {
    const html = render(
      <PhotoManager
        images={[sala]}
        emptyHint="Add the first photo."
        uploadingCount={2}
        error="Could not set the cover"
        onDismissError={() => {}}
        onAddFiles={() => {}}
        onSetCover={() => {}}
        onMoveCategory={() => {}}
        onDelete={() => {}}
      />,
    )

    expect(html).toContain('role="alert"')
    expect(html).toContain('Could not set the cover')
    expect(html).toContain('Uploading 2 photos…')
  })

  it('uses Radix Dialog for both sheets and the delete confirmation', () => {
    const source = readFileSync(
      join(process.cwd(), 'src/domains/property/components/photos/PhotoSheets.tsx'),
      'utf8',
    )

    expect(source).toContain("from '@radix-ui/react-dialog'")
    expect(source).toContain('Dialog.Root')
    expect(source).toContain('Dialog.Overlay')
    expect(source).toContain('Dialog.Content')
  })
})
