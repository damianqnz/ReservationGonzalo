import { renderToStaticMarkup } from 'react-dom/server'
import AccessForm from '../AccessForm'
import PropertyEditForm from '../PropertyEditForm'

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn(), refresh: jest.fn() }) }))
jest.mock('next/dynamic', () => () => () => null)
jest.mock('sileo', () => ({ sileo: { promise: jest.fn() } }))

const access = {
  id: 'p1', title: 'Casa', accessCode: null, wifiName: null, wifiPassword: null,
  floor: null, accessInstructions: null, contactPhone: null, accessAutoSend: true, accessSendHoursBefore: 24,
}

const property = {
  ...access, description: 'd', address: 'a', city: 'Lisboa', zipCode: null,
  securityDeposit: 0, checkInTime: '15:00', checkOutTime: '11:00', cancellationPolicy: 'FLEXIBLE' as const,
  minNights: 1, maxNights: 365,
  pricePerNight: 100, cleaningFee: 10, maxGuests: 2, bedrooms: 1, bathrooms: 1, beds: 1,
  hasRooms: false, bedsConfig: null, bathroomType: null, services: null,
  latitude: 38.7, longitude: -9.1, arrivalType: 'autonomous', floors: 2, hasElevator: false,
  towelsIncluded: false, petsAllowed: false, childrenAllowed: false, smokingAllowed: false,
  spaceDescription: null, accessInfo: null, interactionInfo: null, additionalInfo: null,
  parkingInfo: null, extraServices: null, houseRules: null, cancellationDays: null,
  licenseNumber: null, hostDescription: null, airbnbUrl: null, bookingUrl: null,
}

const ids = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
const labelTargets = (html: string) => [...html.matchAll(/<label[^>]* for="([^"]+)"/g)].map((m) => m[1])
/** Text inputs, textareas and selects a person types into (radios are wrapped in their own label). */
const controls = (html: string) =>
  [...html.matchAll(/<(input|textarea|select)\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => !/type="(radio|checkbox)"/.test(tag))

describe('AccessForm labels (S33)', () => {
  const html = renderToStaticMarkup(<AccessForm property={access} />)

  it('binds every label to an existing control', () => {
    const targets = labelTargets(html)
    // six fields, the automatic switch and its hours
    expect(targets).toHaveLength(8)
    for (const target of targets) expect(ids(html)).toContain(target)
  })

  it('gives every input an id that a label points at', () => {
    const targets = labelTargets(html)
    const list = controls(html)
    expect(list).toHaveLength(7)
    for (const tag of list) {
      const id = /\bid="([^"]+)"/.exec(tag)?.[1]
      expect(id).toBeTruthy()
      expect(targets).toContain(id)
    }
  })
})

describe('PropertyEditForm labels (S33)', () => {
  const html = renderToStaticMarkup(<PropertyEditForm property={property} />)

  it('binds every label to an existing control', () => {
    const targets = labelTargets(html)
    expect(targets.length).toBeGreaterThanOrEqual(30)
    for (const target of targets) expect(ids(html)).toContain(target)
    expect(new Set(targets).size).toBe(targets.length)
  })

  it('names the radio and checkbox groups through aria-labelledby', () => {
    const refs = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map((m) => m[1])
    expect(refs).toHaveLength(3)
    for (const ref of refs) expect(ids(html)).toContain(ref)
  })

  it('keeps ids unique across the form', () => {
    const all = ids(html)
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('PropertyEditForm listing URLs (S5)', () => {
  const html = renderToStaticMarkup(
    <PropertyEditForm
      property={{
        ...property,
        airbnbUrl: 'https://www.airbnb.com/rooms/12345',
        bookingUrl: null,
      }}
    />,
  )

  it('renders editable Airbnb and Booking URL inputs bound to their labels', () => {
    expect(html).toContain('name="airbnbUrl"')
    expect(html).toContain('value="https://www.airbnb.com/rooms/12345"')
    expect(html).toContain('name="bookingUrl"')
    expect(labelTargets(html)).toContain('property-edit-airbnbUrl')
    expect(labelTargets(html)).toContain('property-edit-bookingUrl')
  })
})
