import * as React from 'react'
import {
  EMAIL_BOOKING_SELECT,
  sendBookingConfirmationToGuest,
  sendNewBookingNotificationToOwner,
  type BookingWithProperty,
} from '../emailService'
import { shouldEmailBookingOwner } from '../notificationService'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
// Translated strings echo their values so rendered copy can be asserted
jest.mock('next-intl', () => ({
  createTranslator: () =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) => `${key}(${Object.values(values ?? {}).join(',')})`,
      { rich: (key: string) => key },
    ),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn().mockResolvedValue({ get: () => undefined }) }))
jest.mock('../notificationService', () => ({
  shouldEmailBookingOwner: jest.fn(),
  findBookingOwnerEmail: jest.fn(async () => process.env.OWNER_EMAIL ?? null),
}))

function renderedText(): string {
  const { react } = send.mock.calls[0][0] as { react: React.ReactElement<Record<string, unknown>> }
  const template = react.type as (props: Record<string, unknown>) => unknown
  return JSON.stringify(template(react.props))
}

const booking: BookingWithProperty = {
  id: 'b1',
  confirmationCode: 'RG-ABC123',
  guestName: 'Guest',
  guestEmail: 'g@x.pt',
  guestCount: 3,
  adults: 2,
  children: 1,
  checkIn: new Date('2026-01-10'),
  checkOut: new Date('2026-01-12'),
  nights: 2,
  pricePerNight: 100,
  cleaningFee: 0,
  securityDeposit: 0,
  totalPrice: 200,
  currency: 'EUR',
  property: null,
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.pt'
  process.env.OWNER_EMAIL = 'owner@x.pt'
  send.mockResolvedValue({ error: null })
  ;(shouldEmailBookingOwner as jest.Mock).mockResolvedValue(true)
})

describe('emailService guest breakdown (S5)', () => {
  it('EMAIL_BOOKING_SELECT loads guestCount, adults and children', () => {
    expect(EMAIL_BOOKING_SELECT.guestCount).toBe(true)
    expect(EMAIL_BOOKING_SELECT.adults).toBe(true)
    expect(EMAIL_BOOKING_SELECT.children).toBe(true)
  })

  it('the guest confirmation shows adults and children', async () => {
    await sendBookingConfirmationToGuest(booking, 'pt')
    const text = renderedText()
    expect(text).toContain('labels.guests')
    expect(text).toContain('common.guestsBreakdown(2,1)')
  })

  it('the owner new-booking email shows adults and children', async () => {
    await sendNewBookingNotificationToOwner(booking, 'pt')
    expect(renderedText()).toContain('common.guestsBreakdown(2,1)')
  })

  it('falls back to the plain guest total for legacy bookings without a breakdown', async () => {
    await sendBookingConfirmationToGuest({ ...booking, adults: null, children: 0 }, 'pt')
    const text = renderedText()
    expect(text).toContain('common.guestsCount(3)')
    expect(text).not.toContain('common.guestsBreakdown(')
  })
})
