import * as React from 'react'
import {
  EMAIL_BOOKING_SELECT,
  sendBookingConfirmationToGuest,
  sendNewBookingNotificationToOwner,
  sendCheckInReminderToOwner,
  type BookingWithProperty,
} from '../emailService'
import { shouldEmailBookingOwner } from '../notificationService'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
// Translated strings echo their values so rendered amounts can be asserted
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

const euro = (amount: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' }).format(amount)

/** Expands the (function) template once and serialises its element tree so text can be searched. */
function renderedText(): string {
  const { react } = send.mock.calls[0][0] as { react: React.ReactElement<Record<string, unknown>> }
  const template = react.type as (props: Record<string, unknown>) => unknown
  return JSON.stringify(template(react.props))
}

// 200 total, 40 discount → the guest pays 160
const discounted: BookingWithProperty = {
  id: 'b1',
  confirmationCode: 'RG-ABC123',
  guestName: 'Guest',
  guestEmail: 'g@x.pt',
  checkIn: new Date('2026-01-10'),
  checkOut: new Date('2026-01-12'),
  nights: 2,
  pricePerNight: 100,
  cleaningFee: 0,
  securityDeposit: 0,
  totalPrice: 200,
  discountAmount: 40,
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

describe('emailService amounts use the final price (T4b)', () => {
  it('EMAIL_BOOKING_SELECT loads discountAmount', () => {
    expect(EMAIL_BOOKING_SELECT.discountAmount).toBe(true)
  })

  it('guest confirmation total is total − discount', async () => {
    await sendBookingConfirmationToGuest(discounted, 'en')
    const text = renderedText()
    expect(text).toContain(`bookingConfirmation.total(${euro(160)})`)
    expect(text).not.toContain(`bookingConfirmation.total(${euro(200)})`)
  })

  it('owner new-booking email shows the final price', async () => {
    await sendNewBookingNotificationToOwner(discounted, 'en')
    const text = renderedText()
    expect(text).toContain(euro(160))
    expect(text).not.toContain(euro(200))
  })

  it('owner check-in reminder shows the final price as total paid', async () => {
    await sendCheckInReminderToOwner(discounted, 'en')
    const text = renderedText()
    expect(text).toContain(euro(160))
    expect(text).not.toContain(euro(200))
  })

  it('a booking without a discount still shows its full total', async () => {
    await sendNewBookingNotificationToOwner({ ...discounted, discountAmount: null }, 'en')
    expect(renderedText()).toContain(euro(200))
  })

  it('guest confirmation lists the discount line between the items and the total', async () => {
    await sendBookingConfirmationToGuest(discounted, 'en')
    const text = renderedText()
    const discountAt = text.indexOf(`bookingConfirmation.discount(${euro(40)})`)
    const totalAt = text.indexOf('bookingConfirmation.total(')
    expect(discountAt).toBeGreaterThan(-1)
    expect(discountAt).toBeLessThan(totalAt)
  })

  it('guest confirmation has no discount line without a discount', async () => {
    await sendBookingConfirmationToGuest({ ...discounted, discountAmount: null }, 'en')
    expect(renderedText()).not.toContain('bookingConfirmation.discount(')
    await sendBookingConfirmationToGuest({ ...discounted, discountAmount: 0 }, 'en')
    const { react } = send.mock.calls[1][0] as { react: React.ReactElement<Record<string, unknown>> }
    const template = react.type as (props: Record<string, unknown>) => unknown
    expect(JSON.stringify(template(react.props))).not.toContain('bookingConfirmation.discount(')
  })
})
