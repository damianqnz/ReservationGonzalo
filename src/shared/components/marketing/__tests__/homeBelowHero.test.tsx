import { renderToStaticMarkup } from 'react-dom/server'
import SearchCard from '../SearchCard'
import TrustBadges from '../TrustBadges'
import WhyBookDirect from '../WhyBookDirect'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'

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

jest.mock('next-intl/server', () => ({
  getLocale: async () => locale,
  getTranslations: async (ns: string) => makeT(ns),
}))

jest.mock('next-intl', () => ({
  useLocale: () => locale,
  useTranslations: (ns: string) => makeT(ns),
}))

jest.mock('next/dynamic', () => () => () => null)

const HARDCODED_COLOUR = /\b(?:bg|text|border|ring|divide)-(?:white|black|gray)(?:-|\/|\b)/

function render(node: React.ReactNode, loc: Locale) {
  locale = loc
  return renderToStaticMarkup(node)
}

async function renderAsync(component: () => Promise<React.ReactNode>, loc: Locale) {
  locale = loc
  return renderToStaticMarkup(await component())
}

describe('SearchCard (S4, S8)', () => {
  it('renders the dates, guests and search controls with project tokens and lucide icons', () => {
    const html = render(<SearchCard />, 'pt')

    // e2e selectors: first button = dates trigger, search button carries bg-primary
    expect(html.indexOf('Datas')).toBeGreaterThan(-1)
    expect(html.indexOf('Hóspedes')).toBeGreaterThan(-1)
    expect(html).toContain('Procurar')
    expect(html).toMatch(/<button[^>]*aria-label="Limpar datas"|<button[^>]*>[\s\S]*?<\/button>/)
    expect(html).not.toMatch(HARDCODED_COLOUR)
    expect(html).not.toContain('material-symbols')
    expect(html).not.toContain('-mt-10')
    expect(html).toContain('bg-surface')
    expect(html).toContain('ring-line')
    expect(html).toMatch(/<button[^>]*class="[^"]*bg-primary/)
  })

  it('translates the controls in en and es', () => {
    const english = render(<SearchCard />, 'en')
    expect(english).toContain('Dates')
    expect(english).toContain('Guests')
    expect(english).toContain('Search')

    const spanish = render(<SearchCard />, 'es')
    expect(spanish).toContain('Fechas')
    expect(spanish).toContain('Huéspedes')
  })
})

describe('TrustBadges (S4, S8)', () => {
  it('renders the three trust points as a centred row without the old scroll hack', async () => {
    const html = await renderAsync(TrustBadges, 'pt')

    expect(html).toContain('Melhor tarifa')
    expect(html).toContain('Cancelamento flexível')
    expect(html).toContain('Suporte 24/7')
    expect(html).toContain('justify-center')
    expect(html).toContain('flex-wrap')
    expect(html).not.toContain('overflow-x-auto')
    expect(html).not.toContain('pt-20')
    expect(html).not.toMatch(HARDCODED_COLOUR)
    expect(html).not.toContain('material-symbols')
    expect(html).not.toContain('<section')
  })

  it('translates the trust row in en and es', async () => {
    expect(await renderAsync(TrustBadges, 'en')).toContain('Best rate')
    expect(await renderAsync(TrustBadges, 'es')).toContain('Mejor tarifa')
  })
})

describe('WhyBookDirect (S8)', () => {
  it('sits on a surface section with separated benefits and no nested cards or hardcoded whites', async () => {
    const html = await renderAsync(WhyBookDirect, 'pt')

    expect(html).toContain('Porquê reservar comigo?')
    expect(html).toContain('Melhor Preço Garantido')
    expect(html).toContain('Reserva Segura')
    expect(html).toContain('Atendimento Personalizado')

    expect(html).toContain('bg-surface')
    // Only the section itself carries the surface background; benefits are not nested surface cards
    expect(html.match(/bg-surface/g)).toHaveLength(1)
    expect(html).toContain('md:grid-cols-3')
    expect(html).not.toMatch(HARDCODED_COLOUR)
    expect(html).not.toContain('material-symbols')
  })

  it('translates the benefit copy in en and es', async () => {
    expect(await renderAsync(WhyBookDirect, 'en')).toContain('Why book with me?')
    expect(await renderAsync(WhyBookDirect, 'es')).toContain('¿Por qué reservar conmigo?')
  })
})
