import { renderToStaticMarkup } from 'react-dom/server'
import BookingDetailModal from '../BookingDetailModal'
import type { BookingRow } from '@/app/dashboard/reservations/page'

jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))

const booking = (discountAmount: number | null): BookingRow => ({
  id: 'b1', confirmationCode: 'RG-AAAAAA', guestName: 'Ana', guestEmail: 'ana@a.com', guestPhone: null,
  guestCountry: null, guestCount: 2, adults: 2, children: 0, checkIn: '2027-06-01T00:00:00.000Z',
  checkOut: '2027-06-08T00:00:00.000Z', nights: 7, status: 'CONFIRMED', source: 'DIRECT', totalPrice: 770,
  discountAmount, paymentStatus: 'PAID', guestMessage: null, couponCode: null, checkedInAt: null, checkedOutAt: null,
  property: {
    id: 'p', title: 'Casa', type: 'ENTIRE_PLACE', accessCode: null, wifiName: null, wifiPassword: null,
    floor: null, accessInstructions: null, contactPhone: null,
  },
  room: null,
  access: {
    sent: null, failure: null, sending: false, scheduledFor: null, hostSends: false,
    missing: [], refusal: null, unpaid: false, otherFailures: [], confirmation: null, shareLink: false,
  },
})

describe('booking detail total', () => {
  it.each([[690, '€80.00'], [null, '€770.00']])('with discount %s shows %s', (discount, total) => {
    const html = renderToStaticMarkup(<BookingDetailModal booking={booking(discount)} isOpen onClose={() => {}} />)
    expect(html).toMatch(new RegExp(`detail\\.total</span><span[^>]*>${total}<`))
  })
})
