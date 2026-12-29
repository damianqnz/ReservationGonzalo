import { renderToStaticMarkup } from 'react-dom/server'
import type { ComponentProps } from 'react'
import PropertyDetailsClient from '../PropertyDetailsClient'

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (ns: string) => (key: string, vars?: Record<string, unknown>) =>
    `${ns}.${key}${vars ? JSON.stringify(vars) : ''}`,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src }: { src: string }) => <span data-image-src={src} />,
}))
jest.mock('../PropertyMapWrapper', () => ({ __esModule: true, default: () => null }))
jest.mock('../PropertyGallery', () => ({ __esModule: true, default: () => null }))
jest.mock('sileo', () => ({ sileo: {} }))

type Props = ComponentProps<typeof PropertyDetailsClient>

const room = (id: string, over: Record<string, unknown> = {}) => ({
  id, name: `Room ${id}`, description: null, type: 'DOUBLE', maxGuests: 2, bedrooms: 3, bathrooms: 1,
  beds: 1, pricePerNight: 60, bedsList: null, bathroomType: null, images: [], services: ['Surf board'],
  ...over,
})

const property: Props['property'] = {
  id: 'p1', title: 'Casa', slug: 'casa', description: 'Desc', type: 'HOUSE', address: 'Rua', city: 'Parede',
  country: 'PT', currency: 'GBP', maxGuests: 4, bedrooms: 2, bathrooms: 1, beds: 2, area: null,
  pricePerNight: 100, cleaningFee: 35, securityDeposit: 150, checkInTime: '16:30', checkOutTime: '10:00',
  cancellationPolicy: 'STRICT', minNights: 2, maxNights: 14, images: [], services: ['Hot water'],
  reviews: [
    { id: 'v1', guestName: 'Ana', rating: 4, comment: '  ', ownerReply: 'Thanks Ana', source: 'WEBSITE', date: null },
  ],
  owner: { id: 'o', name: null, image: null, createdAt: '2020-01-01T00:00:00.000Z' },
  licenseNumber: null, hostDescription: null, spaceDescription: null, accessInfo: null, interactionInfo: null,
  additionalInfo: null, parkingInfo: null, extraServices: null, smokingAllowed: false, houseRules: null,
  cancellationDays: null, pricingRules: [{ type: 'WEEKEND_MARKUP', value: 10, isPercentage: false }],
  avgRating: 4, reviewCount: 1, lat: null, lng: null, hasRooms: true, floors: null, hasElevator: false,
  towelsIncluded: false, arrivalType: null, petsAllowed: false, childrenAllowed: true, bedsConfig: null,
  bathroomType: null, airbnbUrl: 'https://www.airbnb.com/rooms/1', bookingUrl: null,
  rooms: [room('a'), room('b', { pricePerNight: 80 })],
}

const quote = (total: number, pricePerNight: number) => ({
  nights: 3, pricePerNight, cleaningFee: 35, securityDeposit: 150, total, currency: 'GBP',
})

function render(over: Partial<Props> = {}) {
  return renderToStaticMarkup(
    <PropertyDetailsClient
      property={property}
      offerableRoomIds={['a', 'b']}
      propertyOfferable={false}
      quotes={{}}
      {...over}
    />,
  )
}

const dates = {
  checkIn: '2027-01-07T00:00:00.000Z',
  checkOut: '2027-01-10T00:00:00.000Z',
  nights: 3,
  quotes: { a: quote(425.5, 80.17), b: quote(500, 105) },
}

describe('PropertyDetailsClient', () => {
  it('shows the server quote of the selected room, unrounded, in the property currency (S4)', () => {
    const first = render({ ...dates, initialRoomId: 'a' })
    expect(first).toContain('Property.total{&quot;total&quot;:&quot;£425.50&quot;}')
    expect(first).toContain('£80.17')
    expect(render({ ...dates, initialRoomId: 'b' })).toContain('Property.total{&quot;total&quot;:&quot;£500&quot;}')
    expect(first).not.toContain('€')
  })

  it('shows no total while no room is selected (S4)', () => {
    expect(render(dates)).not.toContain('Property.total')
  })

  it('shows room services and bedrooms, stay limits and listing links (S3)', () => {
    const html = render()
    expect(html).toContain('Surf board')
    expect(html).toContain('Hot water')
    expect(html).toContain('Property.tags.bedrooms{&quot;count&quot;:3}')
    expect(html).toContain('Property.rules.arrival.minStay{&quot;count&quot;:2}')
    expect(html).toContain('Property.rules.arrival.maxStay{&quot;count&quot;:14}')
    expect(html).toContain('href="https://www.airbnb.com/rooms/1"')
    expect(html).not.toContain('Guest.reviews.links.booking')
  })

  it('shows the owner reply and no quotes around an empty comment (S5)', () => {
    const html = render()
    expect(html).toContain('Thanks Ana')
    expect(html).not.toContain('&quot;  &quot;')
  })

  it('shows the empty reviews state with the configured listing links (S5)', () => {
    const html = render({ property: { ...property, reviews: [], avgRating: null, reviewCount: 0 } })
    expect(html).toContain('Property.reviews.emptyTitle')
    expect(html).toContain('href="https://www.airbnb.com/rooms/1"')
  })

  it('invents no sub-ratings, owner name, image or fallback text (S6)', () => {
    const html = render()
    for (const invented of [
      'cleanliness', 'communication', 'Gonzalo Rodr', 'Property.hostLabel', 'placeholder.jpg',
      'descriptionFallback', 'interaction.fallback', 'access.fallback', 'disclaimer', 'specs.stairs',
    ]) {
      expect(html).not.toContain(invented)
    }
  })
})

describe('PropertyDetailsClient — stay limits (S9)', () => {
  const refused = { ...dates, quotes: {} }
  const min = (count: number) => `Property.stayLimit.min{&quot;count&quot;:${count}}`
  const bar = (html: string) => html.slice(html.indexOf('fixed bottom-0'))

  it('explains the minimum of the selected room and offers new dates instead of booking', () => {
    const html = render({ ...refused, initialRoomId: 'a', stayLimits: { a: { kind: 'min', nights: 5 } } })
    expect(bar(html)).toContain(min(5))
    expect(bar(html)).toContain('Property.availability.change')
    expect(bar(html)).not.toContain('Property.bookNow')
    expect(bar(html)).not.toContain('Property.total')
  })

  it('leaves a bookable room alone when another one is refused', () => {
    const html = render({ ...dates, initialRoomId: 'b', stayLimits: { a: { kind: 'min', nights: 5 } } })
    expect(html).not.toContain('Property.stayLimit')
    expect(bar(html)).toContain('Property.bookNow')
    expect(bar(html)).toContain('Property.total')
  })

  it('shows the shortest accepted stay when every offered room is refused and none is chosen', () => {
    const limits = { a: { kind: 'min' as const, nights: 7 }, b: { kind: 'min' as const, nights: 5 } }
    const html = render({ ...refused, stayLimits: limits })
    expect(bar(html)).toContain(min(5))
    expect(bar(html)).not.toContain('Property.rooms.chooseRoom')
  })

  it('asks for a room while one of them can still take the stay', () => {
    const html = render({ ...dates, stayLimits: { a: { kind: 'min', nights: 5 } } })
    expect(html).not.toContain('Property.stayLimit')
    expect(bar(html)).toContain('Property.rooms.chooseRoom')
  })

  it('gives the property limit as the reason when it leaves no unit to offer', () => {
    const html = render({ ...refused, offerableRoomIds: [], stayLimits: { property: { kind: 'max', nights: 14 } } })
    expect(bar(html)).toContain('Property.stayLimit.max{&quot;count&quot;:14}')
    expect(html).not.toContain('Property.availability.noneSubtitle')
    expect(bar(html)).toContain('Property.availability.change')
  })
})
