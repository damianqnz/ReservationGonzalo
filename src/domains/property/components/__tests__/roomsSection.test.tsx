import { renderToStaticMarkup } from 'react-dom/server'
import RoomsSection from '../RoomsSection'
import pt from '../../../../../messages/pt.json'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'
import { getActivePropertyWithRoomsBySlug } from '@/domains/property/services/propertyService'

jest.mock('@/domains/property/services/propertyService', () => ({
  getActivePropertyWithRoomsBySlug: jest.fn(),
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

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    title: 'Casa M&O',
    slug: 'casa-mo',
    ownerId: 'u1',
    city: 'Parede',
    country: 'Portugal',
    bedrooms: 4,
    maxGuests: 10,
    petsAllowed: false,
    childrenAllowed: true,
    smokingAllowed: false,
    checkInTime: '15:00',
    checkOutTime: '11:00',
    cancellationPolicy: 'FLEXIBLE',
    houseRules: 'Não fazer barulho depois das 22h.',
    services: JSON.stringify(['WiFi', 'Máquina de lavar']),
    amenities: [{ amenity: { name: 'Private pool' } }, { amenity: { name: 'BBQ grill' } }],
    rooms: [
      {
        id: 'r0',
        name: 'Casa completa',
        type: 'ENTIRE_PLACE',
        maxGuests: 10,
        bathrooms: 2,
        beds: 7,
        bedsList: '1 cama de casal + 3 quartos com 2 camas de solteiro',
        description: 'Reserve a casa inteira.',
        services: null,
        images: [],
      },
      {
        id: 'r1',
        name: 'Quarto 1',
        type: 'DOUBLE',
        maxGuests: 2,
        bathrooms: 0,
        beds: 1,
        bedsList: '1 cama de casal',
        description: 'Quarto com cama de casal.',
        services: JSON.stringify(['Água quente']),
        images: [{ id: 'i1', url: '/world/stop-3-quarto-1.webp', alt: 'Quarto 1' }],
      },
    ],
    ...overrides,
  }
}

async function render(loc: Locale, property: unknown = fixture()) {
  locale = loc
  mockProperty.mockResolvedValue(property)
  const element = await RoomsSection()
  return renderToStaticMarkup(element)
}

const HARDCODED_COLOUR = /\b(?:bg|text|border|ring|divide)-(?:white|black|gray)(?:-|\/|\b)/

describe('RoomsSection — #habitaciones renders what the owner configured (S3)', () => {
  beforeEach(() => jest.clearAllMocks())

  it('renders rooms, amenities, services, policies and house rules from the DB in Portuguese', async () => {
    const html = await render('pt')

    expect(html).toContain('id="habitaciones"')
    expect(html).toContain('data-spy="#habitaciones"')

    // Rooms: name, description, beds, guests, bathrooms, room services
    expect(html).toContain('Casa completa')
    expect(html).toContain('Quarto 1')
    expect(html).toContain('Reserve a casa inteira.')
    expect(html).toContain('Quarto com cama de casal.')
    expect(html).toContain('1 cama de casal')
    expect(html).toContain('Até 10 pessoas')
    expect(html).toContain('Até 2 pessoas')
    expect(html).toContain('2 banheiros')
    expect(html).toContain('Água quente')

    // Property amenities (DB English names translated) and services (PT checklist labels translated)
    expect(html).toContain('Comodidades e serviços')
    expect(html).toContain('Piscina privada')
    expect(html).toContain('Churrasqueira')
    expect(html).toContain('Máquina de lavar')

    // Check-in/out, cancellation policy, pets/children/smoking, free-text rules
    expect(html).toContain('15:00')
    expect(html).toContain('11:00')
    expect(html).toContain('Política Flexível')
    expect(html).toContain('Animais de estimação')
    expect(html).toContain('Não permitidos')
    expect(html).toContain('Crianças')
    expect(html).toContain('Bem-vindas')
    expect(html).toContain('Fumar')
    expect(html).toContain('Proibido')
    expect(html).toContain('Não fazer barulho depois das 22h.')
  })

  it('translates the same stored values in English and Spanish', async () => {
    const english = await render('en')
    expect(english).toContain('Amenities and services')
    expect(english).toContain('Private pool')
    expect(english).toContain('BBQ grill')
    expect(english).toContain('Washing machine')
    expect(english).toContain('Hot water')
    expect(english).toContain('House rules')
    expect(english).toContain('Cancellation policy')
    expect(english).toContain('Not allowed')
    expect(english).toContain('Welcome')

    const spanish = await render('es')
    expect(spanish).toContain('Comodidades y servicios')
    expect(spanish).toContain('Piscina privada')
    expect(spanish).toContain('Barbacoa')
    expect(spanish).toContain('Lavadora')
    expect(spanish).toContain('Agua caliente')
    expect(spanish).toContain('Normas de la casa')
    expect(spanish).toContain('No permitidas')
  })

  it('omits every empty group and invents nothing when the owner left fields blank', async () => {
    const html = await render(
      'pt',
      fixture({
        amenities: [],
        services: null,
        houseRules: '   ',
        cancellationPolicy: null,
        rooms: [
          {
            id: 'r1',
            name: 'Quarto 1',
            type: 'DOUBLE',
            maxGuests: 2,
            bathrooms: 0,
            beds: 1,
            bedsList: '1 cama de casal',
            description: '',
            services: JSON.stringify([]),
            images: [],
          },
        ],
      }),
    )

    expect(html).toContain('id="habitaciones"')
    expect(html).not.toContain('Comodidades e serviços')
    expect(html).not.toContain('Não fazer barulho')
    expect(html).not.toContain('Política Flexível')
    expect(html).not.toContain('Política Moderada')
    expect(html).not.toContain('Política Estrita')
    // Room services with an empty list add no group
    expect(html).not.toContain('Água quente')
  })

  it.each([
    ['pt', 'Ver detalhes'],
    ['en', 'View details'],
    ['es', 'Ver detalles'],
  ] as const)('makes "view details" the action of the whole-house card and every room card in %s (S1)', async (loc, label) => {
    const html = await render(loc)
    const links = [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)]

    expect(links.map((link) => link[1])).toEqual(['/property/casa-mo?roomId=r0', '/property/casa-mo?roomId=r1'])
    for (const link of links) expect(link[2]).toContain(label)
    expect(html).not.toContain('href="#reservar"')
  })

  it('keeps the anchor in the DOM when the property is missing', async () => {
    const html = await render('pt', null)
    expect(html).toContain('id="habitaciones"')
    expect(html).not.toContain('Quarto 1')
  })

  it('uses Arko project tokens and lucide icons only (S8)', async () => {
    const html = await render('pt')
    expect(html).not.toMatch(HARDCODED_COLOUR)
    expect(html).not.toContain('material-symbols')
    expect(html).toContain('bg-background')
    expect(html).toContain('ring-line')
  })
})
