import { Children, isValidElement, type ReactElement } from 'react'
import Home from '../page'
import { getActivePropertyWithRoomsBySlug } from '@/domains/property/services/propertyService'

jest.mock('@/domains/property/services/propertyService', () => ({
  getActivePropertyWithRoomsBySlug: jest.fn(),
}))
jest.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
jest.mock('@/shared/components/layout/Navbar', () => () => null)
jest.mock('@/shared/components/marketing/ScrollWorld', () => () => null)
jest.mock('@/domains/property/components/RoomsSection', () => () => null)
jest.mock('@/domains/property/components/OtherProperties', () => () => null)
jest.mock('@/shared/components/marketing/SearchCard', () => () => null)
jest.mock('@/shared/components/marketing/TrustBadges', () => () => null)
jest.mock('@/shared/components/marketing/WhyBookDirect', () => () => null)
jest.mock('@/domains/review/components/GuestReviews', () => () => null)
jest.mock('@/shared/components/layout/Footer', () => () => null)

const property = {
  id: 'p1', ownerId: 'o1', title: 'Stored title', city: 'Parede', country: 'Portugal', bedrooms: 3,
  maxGuests: 6, petsAllowed: false, amenities: [],
  images: [{ url: '/world/a.webp', publicId: 'casa/a.webp' }],
}

async function jsonLd() {
  const tree = (await Home()) as ReactElement<{ children: unknown }>
  const script = Children.toArray(tree.props.children as ReactElement[]).find(
    (child) => isValidElement(child) && child.type === 'script',
  ) as ReactElement<{ dangerouslySetInnerHTML: { __html: string } }>
  return JSON.parse(script.props.dangerouslySetInnerHTML.__html)
}

describe('home JSON-LD (S6)', () => {
  it('takes name, images and ISO country from the property', async () => {
    ;(getActivePropertyWithRoomsBySlug as jest.Mock).mockResolvedValue(property)
    const data = await jsonLd()
    expect(data.name).toBe('Stored title')
    expect(data.address.addressCountry).toBe('PT')
    expect(data.image).toEqual([expect.stringMatching(/\/world\/a\.webp$/)])
  })

  it('omits images when the property has none', async () => {
    ;(getActivePropertyWithRoomsBySlug as jest.Mock).mockResolvedValue({ ...property, images: [] })
    expect(await jsonLd()).not.toHaveProperty('image')
  })
})
