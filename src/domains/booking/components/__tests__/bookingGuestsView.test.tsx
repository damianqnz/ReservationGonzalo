import { renderToStaticMarkup } from 'react-dom/server'
import BookingDetailModal from '../BookingDetailModal'
import ReservationsTable from '../ReservationsTable'
import AddBookingModal from '../AddBookingModal'
import type { BookingRow } from '@/app/dashboard/reservations/page'
import pt from '../../../../../messages/pt.json'

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))
jest.mock('next-intl', () => ({
  useLocale: () => 'pt',
  useTranslations: (ns: string) => (key: string, vars?: Record<string, unknown>) => {
    const path = `${ns}.${key}`.split('.')
    const value = path.reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' && part in node
          ? (node as Record<string, unknown>)[part]
          : undefined,
      pt,
    )
    if (typeof value !== 'string') return `${ns}.${key}`
    return value
      .replace(
        /\{(\w+), plural, =1 \{([^}]*)\} other \{([^}]*)\}\}/g,
        (_match, name: string, one: string, other: string) => {
          const count = Number(vars?.[name] ?? 0)
          return (count === 1 ? one : other).replace(/#/g, String(count))
        },
      )
      .replace(/\{(\w+)\}/g, (match, name: string) =>
        vars && name in vars ? String(vars[name]) : match,
      )
  },
}))

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}))

jest.mock('sileo', () => ({ sileo: { success: jest.fn(), error: jest.fn(), promise: jest.fn() } }))

function booking(overrides: Partial<BookingRow> = {}): BookingRow {
  return {
    id: 'b1',
    confirmationCode: 'RG-AAAAAA',
    guestName: 'Ana Silva',
    guestEmail: 'ana@example.com',
    guestPhone: null,
    guestCountry: 'PT',
    guestCount: 3,
    adults: 2,
    children: 1,
    checkIn: '2030-03-10T00:00:00.000Z',
    checkOut: '2030-03-12T00:00:00.000Z',
    nights: 2,
    status: 'CONFIRMED',
    access: {
      sent: null, failure: null, sending: false, scheduledFor: null, hostSends: false,
      missing: [], refusal: null, unpaid: false, otherFailures: [], confirmation: null, shareLink: false,
    },
    source: 'WEBSITE',
    totalPrice: 200,
    discountAmount: null,
    paymentStatus: 'PAID',
    guestMessage: null,
    couponCode: null,
    checkedInAt: null,
    checkedOutAt: null,
    property: {
      id: 'p1',
      title: 'Casa M&O',
      type: 'HOUSE',
      accessCode: null,
      wifiName: null,
      wifiPassword: null,
      floor: null,
      accessInstructions: null,
      contactPhone: null,
    },
    room: { id: 'r1', name: 'Quarto 1', type: 'DOUBLE' },
    ...overrides,
  }
}

describe('dashboard reservation views show adults and children (S5)', () => {
  it('BookingDetailModal lists adults and children', () => {
    const html = renderToStaticMarkup(
      <BookingDetailModal booking={booking()} isOpen onClose={() => {}} />,
    )
    expect(html).toContain(pt.Dashboard.booking.detail.adults)
    expect(html).toContain(pt.Dashboard.booking.detail.children)
    expect(html).toContain('>2<')
    expect(html).toContain('>1<')
  })

  it('ReservationsTable shows the breakdown alongside the total pax when children travel', () => {
    const html = renderToStaticMarkup(
      <ReservationsTable
        bookings={[booking()]}
        total={1}
        page={1}
        totalPages={1}
        statusFilter=""
        search=""
        propertyId=""
        dateRange=""
      />,
    )
    expect(html).toContain('2 adultos, 1 criança')
  })

  it('AddBookingModal has adult and children fields for the manual booking', () => {
    const html = renderToStaticMarkup(
      <AddBookingModal
        isOpen
        onClose={() => {}}
        onCreated={() => {}}
        properties={[
          {
            id: 'p1',
            title: 'Casa M&O',
            hasRooms: false,
            pricePerNight: 100,
            cleaningFee: 0,
            securityDeposit: 0,
            rooms: [],
          },
        ]}
      />,
    )
    expect(html).toContain(pt.Dashboard.booking.addModal.adults)
    expect(html).toContain(pt.Dashboard.booking.addModal.children)
  })
})
