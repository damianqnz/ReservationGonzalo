import { renderToStaticMarkup } from 'react-dom/server'
import SearchResultsModal, { type SearchProperty } from '../SearchResultsModal'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'

function lookup(ns: string, key: string, vars?: Record<string, unknown>): unknown {
  const value = `${ns}.${key}`
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' && part in node
          ? (node as Record<string, unknown>)[part]
          : undefined,
      CATALOGS[locale],
    )
  if (typeof value !== 'string') return value
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars && name in vars ? String(vars[name]) : match,
  )
}

jest.mock('next-intl', () => ({
  useLocale: () => locale,
  useTranslations: (ns: string) => (key: string, vars?: Record<string, unknown>) => {
    const value = lookup(ns, key, vars)
    return typeof value === 'string' ? value : `${ns}.${key}`
  },
}))

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-src={src} data-alt={alt} />
  ),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

jest.mock('react-dom', () => ({
  ...jest.requireActual('react-dom'),
  createPortal: (children: React.ReactNode) => children,
}))

function property(overrides: Partial<SearchProperty> = {}): SearchProperty {
  return {
    id: 'p1',
    title: 'Casa M&O',
    slug: 'casa-mo',
    city: 'Parede',
    country: 'PT',
    maxGuests: 6,
    bedrooms: 3,
    bathrooms: 2,
    pricePerNight: 120,
    cleaningFee: 30,
    coverImage: null,
    amenities: [],
    avgRating: null,
    reviewCount: 0,
    ...overrides,
  }
}

function render(props: Partial<React.ComponentProps<typeof SearchResultsModal>> = {}) {
  return renderToStaticMarkup(
    <SearchResultsModal
      properties={props.properties ?? [property()]}
      checkIn={props.checkIn}
      checkOut={props.checkOut}
      guests={props.guests}
      adults={props.adults}
      childCount={props.childCount}
      nights={props.nights}
      onClose={props.onClose ?? (() => {})}
      onChangeDates={props.onChangeDates ?? (() => {})}
    />,
  )
}

describe('SearchResultsModal — S6 price and detail query params', () => {
  beforeAll(() => {
    Object.assign(globalThis, { document: { body: null } })
  })

  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'document')
  })

  beforeEach(() => {
    locale = 'pt'
  })

  it('shows the lowest offerable unit price and carries checkIn/checkOut/guests to the detail page', () => {
    const html = render({
      properties: [property({ pricePerNight: 75, title: 'Casa M&O' })],
      checkIn: new Date(2030, 2, 10),
      checkOut: new Date(2030, 2, 12),
      guests: 3,
      nights: 2,
    })

    expect(html).toContain('75€')
    expect(html).not.toMatch(/(?<!\d)0\s*€/)
    const href = html.match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&')
    expect(href).toBe('/property/casa-mo?checkIn=2030-03-10&checkOut=2030-03-12&guests=3')
  })

  it('carries adults and children to the detail page (S5)', () => {
    const html = render({
      properties: [property()],
      checkIn: new Date(2030, 2, 10),
      checkOut: new Date(2030, 2, 12),
      adults: 2,
      childCount: 1,
      guests: 3,
      nights: 2,
    })

    const href = html.match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&')
    expect(href).toBe(
      '/property/casa-mo?checkIn=2030-03-10&checkOut=2030-03-12&adults=2&children=1',
    )
  })

  it.each(['pt', 'en', 'es'] as const)(
    'never shows 0€ and uses the translated price-on-request label in %s',
    (loc) => {
      locale = loc
      const expected = CATALOGS[loc].Home.results.priceOnRequest
      const html = render({
        properties: [property({ pricePerNight: 0, cleaningFee: 0 })],
        nights: 2,
      })

      expect(html).toContain(expected)
      expect(html).not.toMatch(/(?<!\d)0\s*€/)
    },
  )
})

describe('SearchResultsModal — quoted totals (S9/S10)', () => {
  beforeAll(() => {
    Object.assign(globalThis, { document: { body: null } })
  })

  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'document')
  })

  beforeEach(() => {
    locale = 'en'
  })

  it('shows the server total, not nightly x nights plus cleaning', () => {
    const html = render({
      properties: [property({ pricePerNight: 62.5, cleaningFee: 30, totalPrice: 305.5 })],
      nights: 2,
    })

    expect(html).toContain('305.50')
    expect(html).toContain('62.50€')
    expect(html).not.toContain('155')
  })

  it('shows the minimum stay instead of a total', () => {
    const html = render({
      properties: [property({ totalPrice: null, minNights: 4 })],
      nights: 2,
    })

    expect(html).toContain(en.Home.results.minStay.split('{')[0])
    expect(html).not.toContain('Total')
  })
})
