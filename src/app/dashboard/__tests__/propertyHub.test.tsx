import type { AnchorHTMLAttributes, ReactElement, ReactNode } from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'

const mockAuth = jest.fn()
jest.mock('@/shared/lib/auth', () => ({ auth: () => mockAuth() }))

const mockFindUnique = jest.fn()
jest.mock('@/shared/lib/db', () => ({
  db: { property: { findUnique: (...args: unknown[]) => mockFindUnique(...args) } },
}))

jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
  notFound: () => {
    throw new Error('notFound')
  },
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
}))

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}.${key}` : key,
}))

jest.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async (namespace: string) => (key: string, vars?: Record<string, unknown>) =>
    namespace ? `${namespace}.${key}${vars ? JSON.stringify(vars) : ''}` : key,
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import PropertyHubPage from '@/app/dashboard/properties/[id]/page'

const fixture = {
  id: 'prop-1',
  ownerId: 'owner-1',
  title: 'Casa M&O',
  slug: 'casa-mo',
  status: 'DRAFT',
  type: 'APARTMENT',
  description: 'Casa ampla junto ao mar em Lisboa',
  address: 'Rua Principal 12',
  city: 'Lisboa',
  pricePerNight: 120,
  maxGuests: 4,
  bedrooms: 2,
  bathrooms: 1,
  hasRooms: false,
  accessCode: 'SECRET-CODE-123',
  wifiName: 'Casa_WiFi',
  wifiPassword: 'SECRET-WIFI-PASSWORD',
  floor: '2',
  accessInstructions: 'Secret instructions',
  contactPhone: '123456789',
  images: [
    { id: 'img-1', url: '/photos/cover.webp', publicId: 'cover', alt: 'Capa' },
  ],
  _count: { images: 1, rooms: 0, seasonalPrices: 1, pricingRules: 2, icalSyncs: 1, bookings: 2 },
}

async function renderHub(property: unknown = fixture): Promise<string> {
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockFindUnique.mockResolvedValue(property)
  const element = (await PropertyHubPage({ params: Promise.resolve({ id: 'prop-1' }) })) as ReactElement
  return renderToStaticMarkup(element)
}

describe('property hub page (S5)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('redirects unauthenticated visitors to login without querying the property', async () => {
    mockAuth.mockResolvedValue(null)

    await expect(
      PropertyHubPage({ params: Promise.resolve({ id: 'prop-1' }) }),
    ).rejects.toThrow('redirect:/login')
    expect(mockFindUnique).not.toHaveBeenCalled()
  })

  it('returns the same not found as a missing property for another owner', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'owner-2', role: 'OWNER' } })
    mockFindUnique.mockResolvedValue(fixture)

    await expect(
      PropertyHubPage({ params: Promise.resolve({ id: 'prop-1' }) }),
    ).rejects.toThrow('notFound')
  })

  it('returns not found for a non-owner role, hiding property existence', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'USER' } })
    mockFindUnique.mockResolvedValue(fixture)

    await expect(
      PropertyHubPage({ params: Promise.resolve({ id: 'prop-1' }) }),
    ).rejects.toThrow('notFound')
  })

  it('returns not found when the property does not exist', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
    mockFindUnique.mockResolvedValue(null)

    await expect(
      PropertyHubPage({ params: Promise.resolve({ id: 'prop-1' }) }),
    ).rejects.toThrow('notFound')
  })

  it('renders cover, status, publish, preview, readiness and every section link', async () => {
    const html = await renderHub()

    expect(html).toContain('/photos/cover.webp')
    expect(html).toContain('Casa M&amp;O')
    expect(html).toContain('Dashboard.common.propertyStatus.draft')
    expect(html).toContain('Dashboard.property.hub.publish')
    expect(html).toContain('Dashboard.property.hub.readiness.title')
    expect(html).toContain('Dashboard.property.hub.sections.rooms')
    expect(html).toContain('href="/dashboard/properties/prop-1/rooms"')
    expect(html).toContain('href="/dashboard/properties/prop-1/images"')
    expect(html).toContain('href="/dashboard/properties/prop-1/pricing"')
    expect(html).toContain('href="/dashboard/properties/prop-1/access"')
    expect(html).toContain('href="/dashboard/properties/prop-1/ical"')
    expect(html).toContain('href="/dashboard/reservations?propertyId=prop-1"')
    expect(html).toContain('Dashboard.property.hub.previewUnavailable')
    expect(html).not.toContain('href="/property/casa-mo"')
  })

  it('never renders access codes or WiFi passwords in the hub summary', async () => {
    const html = await renderHub()

    expect(html).not.toContain('SECRET-CODE-123')
    expect(html).not.toContain('SECRET-WIFI-PASSWORD')
    expect(html).not.toContain('Secret instructions')
    expect(html).toContain('Dashboard.property.hub.summaries.accessReady')
  })

  it('counts only pending and confirmed bookings with a filtered count query, never booking ids', async () => {
    const html = await renderHub()

    const args = mockFindUnique.mock.calls[0][0] as { select: Record<string, unknown> }
    expect(args.select.bookings).toBeUndefined()
    expect(args.select._count).toEqual({
      select: {
        images: true,
        rooms: true,
        seasonalPrices: true,
        pricingRules: true,
        icalSyncs: true,
        bookings: { where: { status: { in: ['PENDING', 'CONFIRMED'] } } },
      },
    })
    expect(html).toContain('Dashboard.property.hub.summaries.reservationsValue{&quot;count&quot;:2}')
  })

  it('does not treat whitespace-only access fields as configured', async () => {
    const html = await renderHub({
      ...fixture,
      accessCode: '   ',
      wifiName: '\t',
      wifiPassword: ' ',
      floor: '\n',
      accessInstructions: '  \t  ',
      contactPhone: '',
    })

    expect(html).toContain('Dashboard.property.hub.summaries.accessMissing')
    expect(html).not.toContain('Dashboard.property.hub.summaries.accessReady')
  })

  it('shows the public preview link once the property is ACTIVE', async () => {
    const html = await renderHub({ ...fixture, status: 'ACTIVE' })

    expect(html).toContain('href="/property/casa-mo"')
    expect(html).toContain('Dashboard.property.hub.unpublish')
    expect(html).not.toContain('Dashboard.property.hub.previewUnavailable')
  })

  it('section pages link back to the hub', () => {
    const pages = [
      'src/app/dashboard/properties/[id]/edit/page.tsx',
      'src/app/dashboard/properties/[id]/access/page.tsx',
      'src/app/dashboard/properties/[id]/rooms/page.tsx',
      'src/app/dashboard/properties/[id]/images/page.tsx',
      'src/app/dashboard/properties/[id]/pricing/page.tsx',
      'src/app/dashboard/properties/[id]/ical/page.tsx',
    ]
    for (const page of pages) {
      const source = readFileSync(join(process.cwd(), page), 'utf8')
      expect(source).toMatch(/href=\{`\/dashboard\/properties\/\$\{[^}]+\}`\}/)
    }
  })
})
