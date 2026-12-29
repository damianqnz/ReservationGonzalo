import { renderToStaticMarkup } from 'react-dom/server'
import OtherProperties from '../OtherProperties'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'
import { listProperties } from '@/domains/property/services/propertyService'

jest.mock('@/domains/property/services/propertyService', () => ({ listProperties: jest.fn() }))
jest.mock('@/shared/lib/cloudinary', () => ({
  resolveImageUrl: (img: { url: string }) => img.url,
}))
jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-image-src={src} data-image-alt={alt} />
  ),
}))

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'

jest.mock('next-intl/server', () => ({
  getTranslations: async (ns: string) => (key: string, vars?: Record<string, unknown>) => {
    const value = `${ns}.${key}`
      .split('.')
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === 'object' && part in node ? (node as Record<string, unknown>)[part] : undefined,
        CATALOGS[locale],
      )
    return typeof value === 'string'
      ? value.replace(/\{(\w+)\}/g, (match, name: string) => (vars && name in vars ? String(vars[name]) : match))
      : `${ns}.${key}`
  },
}))

const mockList = listProperties as jest.Mock

const featured = { id: 'p1', title: 'Casa M&O', slug: 'casa-mo', city: 'Parede', maxGuests: 10, images: [] }
const other = {
  id: 'p2',
  title: 'Flat Alfama',
  slug: 'flat-alfama',
  city: 'Lisboa',
  maxGuests: 4,
  images: [{ url: '/cover.webp', publicId: 'x', alt: 'Sala' }],
}

async function render(loc: Locale, properties: unknown[] | null) {
  locale = loc
  mockList.mockResolvedValue(
    properties ? { data: { properties }, error: null } : { data: null, error: 'boom', status: 500 },
  )
  const element = await OtherProperties({ ownerId: 'u1', excludeId: 'p1' })
  return element ? renderToStaticMarkup(element) : ''
}

describe('OtherProperties — the same owner\'s other ACTIVE properties (S2)', () => {
  beforeEach(() => jest.clearAllMocks())

  it.each([
    ['pt', 'Ver detalhes', 'Até 4 pessoas'],
    ['en', 'View details', 'Up to 4 guests'],
    ['es', 'Ver detalles', 'Hasta 4 personas'],
  ] as const)('shows cover, title, city, capacity and the details link in %s', async (loc, label, capacity) => {
    const html = await render(loc, [featured, other])

    expect(mockList).toHaveBeenCalledWith(1, 100, 'u1')
    expect(html).toContain('data-image-src="/cover.webp"')
    expect(html).toContain('Flat Alfama')
    expect(html).toContain('Lisboa')
    expect(html).toContain(capacity)
    expect(html).toContain('href="/property/flat-alfama"')
    expect(html).toContain(label)
    expect(html).not.toContain('Casa M&amp;O')
  })

  it('shows a placeholder instead of a missing image when there is no cover', async () => {
    const html = await render('en', [{ ...other, images: [] }])

    expect(html).toContain('Flat Alfama')
    expect(html).toContain(CATALOGS.en.Rooms.placeholder)
    expect(html).not.toContain('data-image-src')
  })

  it('renders nothing when the owner has no other property', async () => {
    expect(await render('pt', [featured])).toBe('')
  })

  it('renders nothing when the list cannot be read', async () => {
    expect(await render('pt', null)).toBe('')
  })
})
