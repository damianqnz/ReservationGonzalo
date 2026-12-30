/** @jest-environment node */
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PortalCodePage from '@/app/(guest)/portal/[code]/page'
import { findGuestBookingWithAccess } from '@/domains/booking/services/guestService'

jest.mock('@/domains/booking/services/guestService', () => ({
  findGuestBookingWithAccess: jest.fn(),
  findGuestStayAccess: jest.fn(async () => null),
  findContactPhone: jest.fn(async () => null),
  guestAccessCookieName: () => 'guest',
}))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
  getLocale: jest.fn(async () => 'en'),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }))

async function render(discountAmount: number | null, paymentStatus = 'PAID') {
  ;(findGuestBookingWithAccess as jest.Mock).mockResolvedValue({
    id: 'b1', confirmationCode: 'RG-AAAAAA', status: 'CONFIRMED', paymentStatus,
    checkIn: new Date('2027-06-01'), checkOut: new Date('2027-06-08'), nights: 7, guestCount: 2,
    pricePerNight: 100, cleaningFee: 30, securityDeposit: 40, totalPrice: 770, discountAmount,
    currency: 'EUR', room: null,
    property: {
      title: 'Casa', address: 'Rua 1', city: 'Lisboa', country: 'PT', checkInTime: '15:00',
      checkOutTime: '11:00', cancellationPolicy: 'FLEXIBLE', images: [],
    },
  })
  const page = (await PortalCodePage({ params: Promise.resolve({ code: 'RG-AAAAAA' }) })) as ReactElement
  const detail = page.type as (props: unknown) => Promise<ReactElement>
  return renderToStaticMarkup(await detail(page.props))
}

const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

describe('portal total', () => {
  it('shows what was charged after the stored discount', async () => {
    const out = text(await render(690))
    expect(out).toContain('|discount|-€690.00|')
    expect(out).toContain('|totalPaid|€80.00 EUR|')
  })

  it.each([null, 0])('shows the full total and no discount line for a discount of %s', async (discount) => {
    const out = text(await render(discount))
    expect(out).toContain('|totalPaid|€770.00 EUR|')
    expect(out).not.toContain('|discount|')
    expect(out).not.toContain('|0|')
  })

  it.each(['UNPAID', 'PARTIAL', 'REFUNDED'])('does not call the total paid when the payment is %s', async (status) => {
    const out = text(await render(690, status))
    expect(out).toContain('|total|€80.00 EUR|')
    expect(out).not.toContain('totalPaid')
  })
})
