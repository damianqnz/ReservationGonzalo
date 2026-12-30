import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'

jest.mock('next-intl', () => ({
  useLocale: () => 'es',
  useTranslations: () => (key: string) => key,
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
  useParams: () => ({ id: 'prop-1', roomId: 'room-1' }),
}))

jest.mock('sileo', () => ({
  sileo: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    promise: jest.fn((promise: Promise<unknown>) => promise.finally(() => undefined)),
  },
}))

jest.mock('next/dynamic', () => ({
  __esModule: true,
  default: () => () => <div data-map-stub="" />,
}))

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string
  children?: ReactNode
}

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: LinkProps) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import NewPropertyPage from '@/app/dashboard/properties/new/page'
import NewRoomPage from '@/app/dashboard/properties/[id]/rooms/new/page'
import PropertyEditForm from '@/domains/property/components/PropertyEditForm'
import AccessForm from '@/domains/property/components/AccessForm'
import ImagesClient from '@/domains/property/components/ImagesClient'
import ImageUploader from '@/domains/property/components/ImageUploader'
import DeletePropertyModal from '@/domains/property/components/DeletePropertyModal'
import PricingClient from '@/domains/pricing/components/PricingClient'
import ICalClient from '@/domains/calendar/components/ICalClient'
import CalendarClient from '@/domains/calendar/components/CalendarClient'

function source(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), 'utf8')
}

function render(node: ReactNode): string {
  return renderToStaticMarkup(node).replaceAll('&amp;', '&').replaceAll('&gt;', '>')
}

function tagsWithClass(html: string, tag: string): string[] {
  return [...html.matchAll(new RegExp(`<${tag}[^>]*>`, 'g'))].map((match) => match[0])
}

const propertyFormFixture = {
  id: 'prop-1',
  title: 'Casa M&O',
  description: 'Casa amplia',
  address: 'Rua 1',
  city: 'Parede',
  zipCode: '2775-000',
  pricePerNight: 120,
  cleaningFee: 30,
  securityDeposit: 100,
  checkInTime: '15:00',
  checkOutTime: '11:00',
  cancellationPolicy: 'FLEXIBLE' as const,
  minNights: 1,
  maxNights: 30,
  maxGuests: 6,
  bedrooms: 3,
  bathrooms: 2,
  beds: 4,
  hasRooms: false,
  bedsConfig: null,
  bathroomType: 'private',
  services: null,
  accessCode: null,
  wifiName: null,
  wifiPassword: null,
  floor: null,
  accessInstructions: null,
  contactPhone: null,
  latitude: null,
  longitude: null,
  arrivalType: 'autonomous',
  floors: 1,
  hasElevator: false,
  towelsIncluded: false,
  petsAllowed: false,
  childrenAllowed: true,
  smokingAllowed: false,
  spaceDescription: null,
  accessInfo: null,
  interactionInfo: null,
  additionalInfo: null,
  parkingInfo: null,
  extraServices: null,
  houseRules: null,
  cancellationDays: 0,
  licenseNumber: null,
  hostDescription: null,
  airbnbUrl: null,
  bookingUrl: null,
}

describe('T3 S3 host property pages fit 320-430px without sideways scroll', () => {
  it('list page stacks the header on phones so "Nueva propiedad" never crushes the title', () => {
    const page = source('src/app/dashboard/properties/page.tsx')

    expect(page).toContain('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between')
    expect(page).toMatch(/<div className="min-w-0">\s*<h2[^>]*break-words/)
    expect(page).toMatch(/href="\/dashboard\/properties\/new"[\s\S]*?w-full sm:w-auto justify-center shrink-0/)
    expect(page).toContain('grid grid-cols-3 gap-3 text-center [&>*]:min-w-0')
    expect(page).toContain('flex flex-wrap items-center gap-x-4 gap-y-1')
    expect(page).toContain('break-words')
  })

  it('new property wizard keeps every step inside 320px with a sticky action bar above the tab bar', () => {
    const html = render(<NewPropertyPage />)
    const page = source('src/app/dashboard/properties/new/_components/PropertyWizard.tsx')
    const spaceStep = source('src/app/dashboard/properties/new/_components/StepSpaceLocation.tsx')
    const priceStep = source('src/app/dashboard/properties/new/_components/StepPriceRules.tsx')

    expect(html).toContain('mx-auto max-w-3xl space-y-6 pb-48 min-w-0 lg:pb-28')
    expect(html).toContain('mx-auto max-w-3xl space-y-2')
    expect(html).not.toContain('min-w-[200px]')
    expect(html).toContain('p-4 sm:p-6')
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('[&>*]:min-w-0')
    expect(html).toContain('flex flex-wrap')
    expect(page).toContain('bottom-[calc(4rem+env(safe-area-inset-bottom,0px))]')
    expect(page).toContain('lg:bottom-0 lg:left-64')
    expect(spaceStep).toContain('grid-cols-1 sm:grid-cols-2')
    expect(spaceStep).toContain('[&_select]:min-w-0')
    expect(priceStep).toContain('min-w-0')
    expect(tagsWithClass(html, 'input').every((tag) => !tag.includes('type="radio"') || tag.includes('peer sr-only'))).toBe(true)
  })

  it('sticky wizard actions stay one row on steps 1-3 and two compact rows on step 4', () => {
    const page = source('src/app/dashboard/properties/new/_components/PropertyWizard.tsx')
    const review = source('src/app/dashboard/properties/new/_components/StepReview.tsx')
    const sticky = page.slice(page.indexOf('fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))]'))

    expect(sticky).toContain('flex flex-nowrap items-center gap-2 sm:gap-3')
    expect(sticky).not.toContain('flex-wrap')
    expect(sticky).toContain('aria-label={tCommon(\'back\')}')
    expect(sticky).toContain('title={tCommon(\'back\')}')
    expect(sticky).toContain('h-11 w-11 shrink-0')
    expect(sticky).toContain('min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary')
    expect(sticky).toContain('step < 4 ?')
    expect(sticky).not.toContain('roomsRequiredToPublish')
    expect(review).toContain("t('roomsRequiredToPublish')")
  })

  it('edit page wrapper and PropertyEditForm avoid nested fixed padding, 3-col grids and fixed radios', () => {
    const page = source('src/app/dashboard/properties/[id]/edit/page.tsx')
    expect(page).toContain('max-w-3xl mx-auto space-y-8 min-w-0')
    expect(page).toContain('p-4 sm:p-8')
    expect(page).toContain('flex flex-wrap items-center gap-x-2 gap-y-1')
    expect(page).toContain('break-words')

    const html = render(<PropertyEditForm property={propertyFormFixture} />)

    expect(html).not.toContain('min-w-[200px]')
    expect(html).toContain('p-4 sm:p-6')
    expect(html).toContain('grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4 [&>*]:min-w-0')
    expect(html).not.toContain('grid grid-cols-3 gap-4 mt-4')
    expect(html).toContain('w-full sm:w-auto sm:flex-1 min-w-0')
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('[&>*]:min-w-0')
    expect(html).toContain('flex flex-wrap items-center justify-between gap-3')
    expect(html).toContain('[&_select]:min-w-0')
    expect(tagsWithClass(html, 'input').some((tag) => tag.includes('type="time"') && tag.includes('min-w-0'))).toBe(true)
  })

  it('access page and form let controls shrink and wrap their footer', () => {
    const page = source('src/app/dashboard/properties/[id]/access/page.tsx')
    expect(page).toContain('max-w-2xl mx-auto space-y-8 min-w-0')
    expect(page).toContain('p-4 sm:p-8')
    expect(page).toContain('flex flex-wrap items-center gap-x-2 gap-y-1')

    const html = render(
      <AccessForm
        property={{
          id: 'prop-1',
          title: 'Casa M&O',
          accessCode: null,
          wifiName: null,
          wifiPassword: null,
          floor: null,
          accessInstructions: null,
          contactPhone: null, accessAutoSend: true, accessSendHoursBefore: 24,
        }}
      />,
    )

    expect(html).toContain('grid grid-cols-1 md:grid-cols-2 gap-4 [&>*]:min-w-0')
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('flex flex-wrap items-center justify-between gap-3')
  })

  it('pricing stacks date pairs and wraps seasonal rows and rule fields', () => {
    const html = render(
      <PricingClient
        propertyId="prop-1"
        propertyTitle="Casa M&O"
        basePrice={120}
        initialRooms={[{ id: 'room-1', name: 'Suite' }]}
        initialSeasonalPrices={[
          {
            id: 'season-1',
            name: 'Verano',
            startDate: '2026-06-01',
            endDate: '2026-08-31',
            pricePerNight: 180,
            minNights: 3,
            roomId: null,
          },
        ]}
        initialPricingRules={[
          {
            id: 'rule-1',
            type: 'WEEKEND_MARKUP',
            value: 10,
            isPercentage: true,
          },
        ]}
      />,
    )

    expect(html).toContain('space-y-8 max-w-3xl min-w-0')
    expect(html).toContain('p-4 sm:p-6')
    expect(html).toContain('flex flex-wrap items-center justify-between gap-3')
    expect(html).toContain('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3')
    expect(html).toContain('basis-full sm:basis-auto flex-1 min-w-0')
    expect(html).toContain('flex-1 min-w-0')
    expect(html).toContain('flex flex-col items-stretch gap-4 sm:flex-row sm:flex-wrap sm:items-end')
    expect(html).toContain('min-w-0 max-w-full')
    for (const tag of tagsWithClass(html, 'input').filter((value) => value.includes('type="date"'))) {
      expect(tag).toContain('min-w-0')
    }

    const pricing = source('src/domains/pricing/components/PricingClient.tsx')
    expect(pricing).toContain('grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0')
    expect(pricing).not.toContain('grid grid-cols-2 gap-4')
  })

  it('rooms list header stacks and its cards wrap stats and amenities', () => {
    const page = source('src/app/dashboard/properties/[id]/rooms/page.tsx')

    expect(page).toContain('flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between')
    expect(page).toContain('min-w-0')
    expect(page).toContain('break-words')
    expect(page).toContain('grid grid-cols-3 gap-2 text-center [&>*]:min-w-0')
    expect(page).toContain('flex flex-wrap items-center gap-x-3 gap-y-1')
  })

  it('new room page gives its grids/inputs min-w-0 and wraps its submit row', () => {
    const html = render(<NewRoomPage />)

    expect(html).toContain('space-y-8 max-w-2xl min-w-0')
    expect(html).toContain('p-4 sm:p-6')
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('[&>*]:min-w-0')
    expect(html).toContain('flex flex-wrap gap-3 pb-8')
    expect(html).toContain('[&_select]:min-w-0')
  })

  it('room edit and room images page headers truncate/wrap long titles', () => {
    const editPage = source('src/app/dashboard/properties/[id]/rooms/[roomId]/edit/page.tsx')
    expect(editPage).toContain('space-y-8 max-w-2xl min-w-0')
    expect(editPage).toContain('min-w-0')
    expect(editPage).toContain('break-words')

    const imagesPage = source('src/app/dashboard/properties/[id]/rooms/[roomId]/images/page.tsx')
    expect(imagesPage).toContain('space-y-8 min-w-0')
    expect(imagesPage).toContain('p-4 sm:p-6')
    expect(imagesPage).toContain('min-w-0')
    expect(imagesPage).toContain('break-words')
  })

  it('images page and clients contain long names, flex rows and image grids', () => {
    const page = source('src/app/dashboard/properties/[id]/images/page.tsx')
    expect(page).toContain('space-y-8 min-w-0')
    expect(page).toContain('p-4 sm:p-6')
    expect(page).toContain('truncate')
    expect(page).toContain('break-words')

    const uploaded = {
      id: 'img-1',
      publicId: 'pub-1',
      url: '/photo.webp',
      isCover: true,
      alt: 'Salón',
      order: 0,
      category: 'SALA' as const,
    }
    const html = render(<ImagesClient propertyId="prop-1" propertySlug="casa" initialImages={[uploaded]} />)
    expect(html).toContain('flex flex-wrap items-center justify-between gap-x-3 gap-y-1')
    expect(html).toContain('min-w-0')
    expect(html).toContain('[&>*]:min-w-0')
    expect(html).toContain('shrink-0')
    expect(html).toContain('min-w-0 max-w-full')

    const empty = render(<ImagesClient propertyId="prop-1" propertySlug="casa" initialImages={[]} />)
    expect(empty).toContain('p-6 sm:p-12')

    const uploader = render(
      <ImageUploader
        folder="properties/casa"
        initialImages={[uploaded]}
        saveImageUrl="/api/properties/prop-1/images"
        imageBaseUrl="/api/properties/prop-1/images"
      />,
    )
    expect(uploader).toContain('grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 [&>*]:min-w-0')
    expect(uploader).toContain('min-w-0 max-w-full')
  })

  it('ical client keeps URLs, sync rows and buttons inside 320px', () => {
    const html = render(
      <ICalClient
        propertyId="prop-1"
        propertyTitle="Casa M&O"
        hasRooms={false}
        rooms={[]}
        syncs={[
          {
            id: 'sync-1',
            source: 'Airbnb',
            icalUrl: 'https://www.airbnb.com/calendar/ical/very-long-property-identifier.ics',
            lastSyncedAt: null,
            syncedDates: 0,
            roomId: null,
            roomName: null,
          },
        ]}
        exportUrlProperty="https://example.com/api/ical/prop-1"
        exportUrlsRooms={[]}
      />,
    )

    expect(html).toContain('p-4 sm:p-6')
    expect(html).toContain('flex flex-col sm:flex-row sm:items-center gap-2 min-w-0')
    expect(html).toContain('w-full sm:w-40 shrink-0 break-words')
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('flex items-center gap-2 min-w-0')
    expect(html).toContain('flex flex-wrap items-center gap-2 sm:shrink-0')
  })

  it('host calendar month grid and date forms fit narrow phones', () => {
    const html = render(
      <CalendarClient
        initialMonth="2026-12"
        today="2026-12-10"
        properties={[
          { id: 'prop-1', title: 'Casa M&O', hasRooms: false },
          { id: 'prop-2', title: 'Flat Alfama', hasRooms: false },
        ]}
        rooms={[]}
        bookings={[
          {
            id: 'booking-1',
            confirmationCode: 'ABC123',
            guestName: 'Huésped con nombre muy largo',
            guestEmail: 'guest@example.com',
            guestPhone: null,
            guestCount: 2,
            checkIn: '2026-12-10',
            checkOut: '2026-12-12',
            nights: 2,
            totalPrice: 240,
            status: 'CONFIRMED',
            propertyId: 'prop-1',
            propertyTitle: 'Casa M&O',
            roomId: null,
            roomName: null,
          },
        ]}
        blockedDates={[
          {
            id: 'block-1',
            date: '2026-12-15',
            reason: null,
            type: 'property',
            propertyId: 'prop-1',
            roomId: null,
          },
        ]}
        propertyIdFilter=""
        roomIdFilter=""
      />,
    )

    // seven shrinkable columns, full bleed on phones so day targets stay 44px at 320px
    expect(html).toContain('-mx-4 min-w-0 overflow-hidden')
    // weekdays plus the five weeks December 2026 needs
    expect(html.match(/role="row" class="[^"]*grid grid-cols-7/g)).toHaveLength(6)
    expect(html.match(/role="gridcell" aria-selected="(true|false)" class="min-w-0"/g)).toHaveLength(35)
    // long names are clipped inside their bar, never widening the grid
    expect(html).toContain('min-w-0 items-center gap-0.5 overflow-hidden')
    expect(html).toContain('<span class="truncate">Huésped con nombre muy largo</span>')
    // header and filter shrink
    // the month title wraps instead of being cut
    expect(html).toContain('min-w-0 flex-1 font-display text-xl leading-[1.1]')
    expect(html).toContain('relative block min-w-0 max-w-full flex-1')
    expect(html).toContain('h-11 w-full min-w-0 appearance-none')

    // the block form only mounts when opened, so its narrow-phone rules are read from the source
    const form = source('src/domains/calendar/components/BlockDatesSheet.tsx')
    expect(form).toContain('grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 [&>*]:min-w-0')
    expect(form).toContain('block h-11 w-full min-w-0 max-w-full')
    expect(form).toContain('<SelectField')
    expect(form).toContain('flex flex-wrap gap-2')
    const sheet = source('src/domains/calendar/components/CalendarSheet.tsx')
    expect(sheet).toContain('max-h-[90dvh] w-full overflow-y-auto')
  })

  it('delete property modal keeps controls and actions inside narrow modal', () => {
    const remove = render(
      <DeletePropertyModal
        property={{ id: 'prop-1', title: 'Casa M&O' }}
        isOpen
        onClose={jest.fn()}
        onDeleted={jest.fn()}
      />,
    )
    expect(remove).toContain('flex flex-wrap items-center justify-between px-4 sm:px-6')
    expect(remove).toContain('gap-3')
    expect(remove).toContain('min-w-0')
  })
})
