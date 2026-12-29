import { existsSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import AboutUs from '../AboutUs'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'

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

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'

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

const ROOT = join(__dirname, '../../../../..')
const HARDCODED_COLOUR = /\b(?:bg|text|border|ring|divide)-(?:white|black|gray)(?:-|\/|\b)/
const FORBIDDEN_CLAIMS = /Maria S\.|James|Carlos R\.|XXXXX|20XX|verificad|verified|m[aá]rmol|m[aá]rmore|marble|5 min/i

async function render(loc: Locale) {
  locale = loc
  return renderToStaticMarkup(await AboutUs())
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => collectStrings(item, out))
  return out
}

describe('AboutUs — /about content (S7)', () => {
  it.each(['pt', 'en', 'es'] as const)('renders the host and the real house facts in %s', async (loc) => {
    const html = await render(loc)
    expect(html).toContain(CATALOGS[loc].About.hero.title)
    expect(html).toContain('Casa M&amp;O')
    expect(html).toContain('Gonzalo')
    expect(html).toContain('400')
    expect(html).toContain('Olaf')
    expect(html).toContain('Mel')
  })

  it.each(['pt', 'en', 'es'] as const)('drops invented testimonials, placeholders and unverifiable claims in %s', async (loc) => {
    const html = await render(loc)
    expect(html).not.toMatch(FORBIDDEN_CLAIMS)
    expect(html).not.toContain('picsum.photos')
    expect(html).not.toContain('picsum')
  })

  it.each(['pt', 'en', 'es'] as const)('uses only existing local images in %s', async (loc) => {
    const html = await render(loc)
    const sources = Array.from(html.matchAll(/data-image-src="([^"]+)"/g)).map((match) => match[1])
    expect(sources.length).toBeGreaterThan(0)
    for (const src of sources) {
      expect(src.startsWith('/images/') || src.startsWith('/world/')).toBe(true)
      expect(existsSync(join(ROOT, 'public', src))).toBe(true)
    }
  })

  it('uses European Portuguese wording in the pt About copy', () => {
    const strings = collectStrings(pt.About)
    const joined = strings.join(' ')
    expect(joined).not.toMatch(/\bvoc[êe]\b/i)
    expect(joined).not.toMatch(/banheit/i)
    expect(joined).not.toMatch(/rec[aâ]mara/i)
  })

  it('keeps the About copy free of em and en dashes in every locale', () => {
    for (const loc of ['pt', 'en', 'es'] as const) {
      for (const text of collectStrings(CATALOGS[loc].About)) {
        expect(text).not.toMatch(/[—–]/)
      }
    }
  })
})

describe('AboutUs — Arko design tokens (S8)', () => {
  it.each(['pt', 'en', 'es'] as const)('uses only project tokens in %s, with no white utilities or undefined secondary colour', async (loc) => {
    const html = await render(loc)
    expect(html).not.toMatch(HARDCODED_COLOUR)
    expect(html).not.toMatch(/\b(?:bg|border|ring|text)-secondary\b/)
    expect(html).not.toContain('--color-white-warm-tint')
    expect(html).toContain('bg-background')
    expect(html).toContain('bg-surface')
  })
})
