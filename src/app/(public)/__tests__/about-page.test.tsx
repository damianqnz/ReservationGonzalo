import { existsSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import pt from '../../../../messages/pt.json'
import en from '../../../../messages/en.json'
import es from '../../../../messages/es.json'

jest.mock('next-intl/server', () => ({
  getLocale: async () => locale,
  getTranslations: async (ns: string) => makeT(ns),
}))

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-image-src={src} data-image-alt={alt} />
  ),
}))

jest.mock('@/shared/components/layout/Navbar', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/layout/Footer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/marketing/AboutUs', () => ({ __esModule: true, default: () => null }))

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'

const SITE = 'https://site.example.test'
const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
let AboutPage: typeof import('../about/page').default
let generateMetadata: typeof import('../about/page').generateMetadata

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SITE_URL = SITE
  ;({ default: AboutPage, generateMetadata } = await import('../about/page'))
})

afterAll(() => {
  if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
  else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl
})

const ROOT = join(__dirname, '../../../..')

function lookup(ns: string, key: string, vars?: Record<string, unknown>): unknown {
  const path = `${ns}.${key}`.split('.')
  const value = path.reduce<unknown>(
    (node, part) => (node && typeof node === 'object' && part in node ? (node as Record<string, unknown>)[part] : undefined),
    CATALOGS[locale],
  )
  if (typeof value !== 'string') return value
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars && name in vars ? String(vars[name]) : match,
  )
}

function makeT(ns: string) {
  const t = (key: string, vars?: Record<string, unknown>) => {
    const value = lookup(ns, key, vars)
    return typeof value === 'string' ? value : `${ns}.${key}`
  }
  return Object.assign(t, { raw: (key: string) => lookup(ns, key) })
}

const OG_LOCALES: Record<Locale, string> = {
  pt: 'pt_PT',
  en: 'en_US',
  es: 'es_ES',
}

function publicFileFor(url: string): string {
  const pathname = new URL(url, SITE).pathname
  return join(ROOT, 'public', pathname)
}

function metadataImages(images: unknown): Array<{ url: string; width?: number; height?: number }> {
  const list = Array.isArray(images) ? images : images ? [images] : []
  return list.map((item) =>
    typeof item === 'string' ? { url: item } : (item as { url: string; width?: number; height?: number }),
  )
}

describe('/about metadata (S7, S8)', () => {
  beforeEach(() => {
    locale = 'pt'
  })

  it('uses the active locale for the Open Graph locale in pt, en and es', async () => {
    for (const loc of ['pt', 'en', 'es'] as const) {
      locale = loc
      const metadata = await generateMetadata()
      expect(metadata.openGraph?.locale).toBe(OG_LOCALES[loc])
      expect(metadata.title).toBe(CATALOGS[loc].About.metadata.title)
      expect(metadata.description).toBe(CATALOGS[loc].About.metadata.description)
    }
  })

  it('points canonical and Open Graph URLs at /about', async () => {
    const metadata = await generateMetadata()
    expect(metadata.alternates?.canonical).toBe(`${SITE}/about`)
    expect(metadata.openGraph?.url).toBe(`${SITE}/about`)
  })

  it('uses an existing Open Graph image with its real dimensions, not the balcon3.jpgs typo', async () => {
    const metadata = await generateMetadata()
    const images = metadataImages(metadata.openGraph?.images)
    expect(images).toHaveLength(1)
    for (const image of images) {
      expect(image.url).toBe(`${SITE}/world/og.jpg`)
      expect(existsSync(publicFileFor(image.url))).toBe(true)
      expect(image.width).toBe(1200)
      expect(image.height).toBe(630)
    }

    const twitterImages = metadataImages(metadata.twitter?.images)
    expect(twitterImages.length).toBeGreaterThan(0)
    for (const image of twitterImages) {
      expect(image.url).toBe(`${SITE}/world/og.jpg`)
      expect(existsSync(publicFileFor(image.url))).toBe(true)
    }
  })
})

describe('/about page JSON-LD (S7, S8)', () => {
  beforeEach(() => {
    locale = 'pt'
  })

  it('describes the real house with existing images and no invented credentials or coordinates', async () => {
    const html = renderToStaticMarkup(await AboutPage())
    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)
    expect(match).not.toBeNull()
    const data = JSON.parse(match?.[1] ?? '{}') as Record<string, unknown>

    expect(data['@type']).toBe('LodgingBusiness')
    expect(data.name).toBe('Casa M&O')
    expect(data.address).toMatchObject({
      addressLocality: 'Parede',
      addressCountry: 'PT',
    })
    expect(data.geo).toBeUndefined()
    expect(data.url).toBe(`${SITE}/`)

    const rawImages = Array.isArray(data.image) ? data.image : [data.image]
    expect(rawImages.length).toBeGreaterThan(0)
    for (const raw of rawImages) {
      expect(String(raw).startsWith(`${SITE}/`)).toBe(true)
      expect(existsSync(publicFileFor(String(raw)))).toBe(true)
    }

    expect(JSON.stringify(data)).not.toMatch(/verificad|verified|XXXXX|20XX|no\.\s*XXXXX/i)
  })
})
