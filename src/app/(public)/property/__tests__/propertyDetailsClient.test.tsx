import { renderToStaticMarkup } from 'react-dom/server'
import PropertyDetailsClient from '@/domains/property/components/PropertyDetailsClient'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'
const effects: (() => void)[] = []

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

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useEffect: (effect: () => void) => {
    effects.push(effect)
  },
}))

jest.mock('next-intl', () => ({
  useLocale: () => locale,
  useTranslations: (ns: string) => (key: string, vars?: Record<string, unknown>) => {
    const value = lookup(ns, key, vars)
    return typeof value === 'string' ? value : `${ns}.${key}`
  },
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-src={src} data-alt={alt} />
  ),
}))

jest.mock('react-day-picker', () => ({
  DayPicker: () => <div data-day-picker="true" />,
}))

jest.mock('react-day-picker/locale', () => ({
  enGB: {},
  es: {},
  pt: {},
}))

jest.mock('@/domains/property/components/PropertyMapWrapper', () => ({
  __esModule: true,
  default: () => null,
}))

jest.mock('@/domains/property/components/PropertyGallery', () => ({
  __esModule: true,
  default: () => null,
}))

jest.mock('sileo', () => ({ sileo: { success: jest.fn() } }))

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    title: 'Casa M&O',
    slug: 'casa-mo',
    description: 'Casa com piscina em Parede.',
    type: 'HOUSE',
    address: 'Rua das Flores 1',
    city: 'Parede',
    country: 'PT',
    maxGuests: 8,
    bedrooms: 3,
    bathrooms: 2,
    beds: 5,
    area: 140,
    pricePerNight: 100,
    cleaningFee: 30,
    securityDeposit: 0,
    checkInTime: '15:00',
    checkOutTime: '11:00',
    cancellationPolicy: 'FLEXIBLE',
    minNights: 1,
    maxNights: 365,
    currency: 'EUR',
    airbnbUrl: null,
    bookingUrl: null,
    images: [],
    reviews: [],
    owner: { id: 'u1', name: 'Gonzalo', image: null, createdAt: '2025-01-01T00:00:00.000Z' },
    licenseNumber: null,
    hostDescription: null,
    spaceDescription: null,
    accessInfo: null,
    interactionInfo: null,
    additionalInfo: null,
    parkingInfo: null,
    extraServices: null,
    smokingAllowed: false,
    houseRules: null,
    cancellationDays: null,
    pricingRules: [],
    avgRating: null,
    reviewCount: 0,
    lat: null,
    lng: null,
    hasRooms: true,
    floors: 2,
    hasElevator: false,
    towelsIncluded: true,
    arrivalType: 'autonomous',
    petsAllowed: false,
    childrenAllowed: true,
    bedsConfig: null,
    bathroomType: null,
    services: ['WiFi'],
    rooms: [
      {
        id: 'r-whole',
        name: 'Casa completa',
        description: 'Casa inteira.',
        type: 'ENTIRE_PLACE',
        maxGuests: 8,
        bedrooms: 3,
        bathrooms: 2,
        beds: 5,
        pricePerNight: 180,
        bedsList: null,
        bathroomType: null,
        images: [],
        services: [],
      },
      {
        id: 'r1',
        name: 'Quarto 1',
        description: 'Quarto com cama de casal.',
        type: 'DOUBLE',
        maxGuests: 2,
        bedrooms: 1,
        bathrooms: 1,
        beds: 1,
        pricePerNight: 60,
        bedsList: null,
        bathroomType: null,
        images: [],
        services: [],
      },
      {
        id: 'r2',
        name: 'Quarto 2',
        description: 'Quarto familiar.',
        type: 'FAMILY',
        maxGuests: 4,
        bedrooms: 1,
        bathrooms: 1,
        beds: 2,
        pricePerNight: 90,
        bedsList: null,
        bathroomType: null,
        images: [],
        services: [],
      },
    ],
    ...overrides,
  }
}

function render(props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    <PropertyDetailsClient
      property={(props.property as never) ?? (fixture() as never)}
      checkIn={props.checkIn as string | undefined}
      checkOut={props.checkOut as string | undefined}
      guests={props.guests as number | undefined}
      nights={props.nights as number | undefined}
      quotes={{}}
      offerableRoomIds={(props.offerableRoomIds as string[] | undefined) ?? ['r-whole', 'r1', 'r2']}
      propertyOfferable={(props.propertyOfferable as boolean | undefined) ?? true}
      initialRoomId={props.initialRoomId as string | undefined}
    />,
  )
}

function roomSelector(html: string): string {
  const index = html.indexOf('id="room-selector"')
  expect(index).toBeGreaterThan(-1)
  return html.slice(index)
}

describe('PropertyDetailsClient — S3 offers only available units, keeps property content', () => {
  beforeEach(() => {
    locale = 'pt'
    effects.length = 0
  })

  it('lists only the offerable rooms and/or whole house but keeps all property content', () => {
    const html = render({
      checkIn: '2030-03-10T00:00:00.000Z',
      checkOut: '2030-03-12T00:00:00.000Z',
      guests: 3,
      nights: 2,
      offerableRoomIds: ['r2'],
    })

    const selector = roomSelector(html)
    expect(selector).toContain('Quarto 2')
    expect(selector).not.toContain('Quarto 1')
    expect(selector).not.toContain('Casa completa')
    expect(html).toContain('Casa com piscina em Parede.')
    expect(html).toContain(CATALOGS.pt.Property.services.title)
    expect(html).toContain('Casa M&amp;O')
  })

  it('shows a clear message and a way to change dates/guests when no unit fits', () => {
    const html = render({
      checkIn: '2030-03-10T00:00:00.000Z',
      checkOut: '2030-03-12T00:00:00.000Z',
      guests: 9,
      nights: 2,
      offerableRoomIds: [],
      propertyOfferable: false,
    })

    expect(html).toContain(CATALOGS.pt.Property.availability.noneTitle)
    expect(html).toContain(CATALOGS.pt.Property.availability.noneSubtitle)
    expect(html).toContain(CATALOGS.pt.Property.availability.change)
    expect(html).not.toContain('Reservar agora')
  })

  it('does not allow booking a unit that cannot hold the group without dates', () => {
    const html = render({
      guests: 3,
      offerableRoomIds: ['r2'],
    })

    const selector = roomSelector(html)
    expect(selector).toContain('Quarto 2')
    expect(selector).not.toContain('Quarto 1')
    expect(selector).not.toContain('Casa completa')
  })

  it.each(['pt', 'en', 'es'] as const)(
    'never shows 0€ on the detail page and labels it price on request in %s',
    (loc) => {
      locale = loc
      const zeroRoom = {
        id: 'r1',
        name: 'Quarto 1',
        description: null,
        type: 'DOUBLE',
        maxGuests: 2,
        bedrooms: 1,
        bathrooms: 1,
        beds: 1,
        pricePerNight: 0,
        bedsList: null,
        bathroomType: null,
        images: [],
        services: [],
      }
      const html = render({
        property: fixture({ pricePerNight: 0, rooms: [zeroRoom] }),
        offerableRoomIds: ['r1'],
      })

      expect(html).toContain(CATALOGS[loc].Property.priceOnRequest)
      expect(html).not.toMatch(/(?<!\d)0\s*€/)
    },
  )

  it('does not disable dates from property-level availability data', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { unavailableDates: [] } }),
    })
    Object.assign(globalThis, { fetch: fetchMock })

    render({
      checkIn: '2030-03-10T00:00:00.000Z',
      checkOut: '2030-03-12T00:00:00.000Z',
      guests: 2,
      nights: 2,
    })
    for (const effect of [...effects]) effect()
    await flush()
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
    Reflect.deleteProperty(globalThis, 'fetch')
  })
})

describe('PropertyDetailsClient — S1 preselected unit', () => {
  beforeEach(() => {
    locale = 'pt'
    effects.length = 0
  })

  const pressed = (html: string) =>
    [...html.matchAll(/<button[^>]*aria-pressed="(true|false)".*?<h4[^>]*>([^<]*)<\/h4>/g)]
      .filter((match) => match[1] === 'true')
      .map((match) => match[2])
  const bookingBar = (html: string) => html.slice(html.indexOf('fixed bottom-0'))

  it('selects the initial room and shows its name and price in the booking bar without dates', () => {
    const html = render({ initialRoomId: 'r2' })

    expect(pressed(html)).toEqual(['Quarto 2'])
    expect(bookingBar(html)).toContain('Quarto 2')
    expect(bookingBar(html)).toMatch(/90\s€/)
  })

  it('selects nothing and keeps the property "from" price without an initial room', () => {
    const html = render()

    expect(pressed(html)).toEqual([])
    expect(bookingBar(html)).toContain(CATALOGS.pt.Property.priceFrom)
    expect(bookingBar(html)).toMatch(/100\s€/)
  })
})
