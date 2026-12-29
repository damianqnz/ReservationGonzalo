import { renderToStaticMarkup } from 'react-dom/server'
import GuestReviews from '../GuestReviews'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'
import { getActivePropertyWithRoomsBySlug } from '@/domains/property/services/propertyService'
import { getPublishedReviewsForProperty } from '@/domains/review/services/reviewService'

jest.mock('@/domains/property/services/propertyService', () => ({
  getActivePropertyWithRoomsBySlug: jest.fn(),
}))
jest.mock('@/domains/review/services/reviewService', () => ({
  getPublishedReviewsForProperty: jest.fn(),
}))

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'

/** Resolves the real catalog for the active locale, with simple {arg} interpolation. */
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

const mockProperty = getActivePropertyWithRoomsBySlug as jest.Mock
const mockReviews = getPublishedReviewsForProperty as jest.Mock

function propertyFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    title: 'Casa M&O',
    airbnbUrl: null,
    bookingUrl: null,
    ...overrides,
  }
}

const reviews = [
  {
    id: 'r1',
    guestName: 'María García',
    rating: 5,
    comment: 'Casa impecável e perto da praia.',
    source: 'WEBSITE',
    stayDate: null,
    checkIn: new Date(2026, 4, 15),
  },
  {
    id: 'r2',
    guestName: 'John Smith',
    rating: 4,
    comment: 'Great garden and pool.',
    source: 'AIRBNB',
    stayDate: new Date(2026, 3, 15),
    checkIn: null,
  },
  {
    id: 'r3',
    guestName: 'Ana Silva',
    rating: 3,
    comment: 'Boa localização.',
    source: 'MANUAL',
    stayDate: null,
    checkIn: null,
  },
]

async function render(
  loc: Locale,
  options: { property?: unknown; reviews?: unknown[] } = {},
) {
  locale = loc
  mockProperty.mockResolvedValue(options.property === undefined ? propertyFixture() : options.property)
  mockReviews.mockResolvedValue(options.reviews ?? [])
  const element = await GuestReviews()
  return renderToStaticMarkup(element)
}

const HARDCODED_COLOUR = /\b(?:bg|text|border|ring|divide)-(?:white|black|gray)(?:-|\/|\b)/

describe('GuestReviews — #avaliacoes home reviews section (S5)', () => {
  beforeEach(() => jest.clearAllMocks())

  it('always renders the #avaliacoes anchor, the menu target, even when the property is missing', async () => {
    const html = await render('pt', { property: null })
    expect(html).toContain('id="avaliacoes"')
    expect(html).toContain('data-spy="#avaliacoes"')
    expect(html).toContain('Ainda não há avaliações no site.')
    // no links, no invented ratings
    expect(html).not.toContain('href="http')
    expect(html).not.toContain('fill-primary')
  })

  it('asks the review service only for the casa-mo property, published reviews', async () => {
    await render('pt')
    expect(mockProperty).toHaveBeenCalledWith('casa-mo')
    expect(mockReviews).toHaveBeenCalledWith('p1')
  })

  it('shows the empty state message in pt, en and es', async () => {
    expect(await render('pt')).toContain('Ainda não há avaliações no site.')
    expect(await render('en')).toContain('There are no ratings from the site yet.')
    expect(await render('es')).toContain('Todavía no hay valoraciones desde el sitio.')
  })

  it('shows only the message when both platform URLs are empty', async () => {
    const html = await render('pt', { property: propertyFixture({ airbnbUrl: null, bookingUrl: null }) })
    expect(html).toContain('Ainda não há avaliações no site.')
    expect(html).not.toContain('target="_blank"')
    expect(html).not.toMatch(/airbnb\.com|booking\.com/)
  })

  it('links to Airbnb in a new tab when only airbnbUrl is set', async () => {
    const html = await render(
      'pt',
      { property: propertyFixture({ airbnbUrl: 'https://www.airbnb.com/rooms/12345', bookingUrl: null }) },
    )
    expect(html).toContain('href="https://www.airbnb.com/rooms/12345"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('Ver avaliações no Airbnb')
    expect(html).not.toContain('booking.com')
    expect(html).not.toContain('Ver avaliações no Booking.com')
  })

  it('links to Booking in a new tab when only bookingUrl is set', async () => {
    const html = await render(
      'en',
      { property: propertyFixture({ airbnbUrl: null, bookingUrl: 'https://www.booking.com/hotel/pt/casa-mo.html' }) },
    )
    expect(html).toContain('href="https://www.booking.com/hotel/pt/casa-mo.html"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('See reviews on Booking.com')
    expect(html).not.toContain('airbnb.com')
  })

  it('shows both platform links when both URLs are set', async () => {
    const html = await render(
      'es',
      {
        property: propertyFixture({
          airbnbUrl: 'https://www.airbnb.com/rooms/12345',
          bookingUrl: 'https://www.booking.com/hotel/pt/casa-mo.html',
        }),
      },
    )
    expect(html).toContain('Todavía no hay valoraciones desde el sitio.')
    expect(html).toContain('Ver opiniones en Airbnb')
    expect(html).toContain('Ver opiniones en Booking.com')
  })

  it('renders the published reviews with honest source labels, first name only and real ratings', async () => {
    const html = await render('pt', { reviews })

    // comments
    expect(html).toContain('Casa impecável e perto da praia.')
    expect(html).toContain('Great garden and pool.')
    expect(html).toContain('Boa localização.')

    // first name only, no surname
    expect(html).toContain('María')
    expect(html).not.toContain('García')
    expect(html).toContain('John')
    expect(html).not.toContain('Smith')

    // honest source labels
    expect(html).toContain('Deste site')
    expect(html).toContain('Airbnb')
    expect(html).toContain('Importada pelo anfitrião')

    // ratings: 5 + 4 + 3 filled stars, no invented extra
    expect(html).toContain('data-rating="5"')
    expect(html).toContain('data-rating="4"')
    expect(html).toContain('data-rating="3"')
    expect((html.match(/fill-primary/g) ?? []).length).toBe(12)

    // stay date from the booking when present
    expect(html).toContain('Estadia em maio 2026')

    // no empty state and no platform links when there are reviews
    expect(html).not.toContain('Ainda não há avaliações no site.')
    expect(html).not.toContain('target="_blank"')
  })

  it('labels sources and stay dates in English and Spanish', async () => {
    const english = await render('en', {
      reviews: [reviews[0], { ...reviews[1], source: 'BOOKING' }],
    })
    expect(english).toContain('From this site')
    expect(english).toContain('Booking.com')
    expect(english).toContain('Stay in May 2026')

    const spanish = await render('es', {
      reviews: [{ ...reviews[0], source: 'WEBSITE' }],
    })
    expect(spanish).toContain('De este sitio')
    expect(spanish).toContain('Estancia en mayo 2026')
  })

  it('uses Arko project tokens and lucide icons only (S8)', async () => {
    const withReviews = await render('pt', { reviews })
    expect(withReviews).not.toMatch(HARDCODED_COLOUR)
    expect(withReviews).not.toContain('material-symbols')
    expect(withReviews).toContain('bg-background')
    expect(withReviews).toContain('ring-line')
  })
})
