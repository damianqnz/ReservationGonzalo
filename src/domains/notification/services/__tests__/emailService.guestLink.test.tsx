/** @jest-environment node */
import { renderToStaticMarkup } from 'react-dom/server'
import { EMAIL_BOOKING_SELECT, sendBookingConfirmationToGuest, sendCheckInReminderToGuest } from '../emailService'
import { createGuestLinkToken } from '@/domains/booking/services/guestLink'
import type { BookingWithProperty } from '@/domains/notification/types'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }))
jest.mock('react-email', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
  return {
    Html: Pass, Head: Pass, Body: Pass, Container: Pass, Section: Pass, Text: Pass, Hr: Pass, Heading: Pass,
    Button: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
  }
})
jest.mock('next-intl', () => ({
  createTranslator: ({ locale }: { locale: string }) =>
    Object.assign((key: string) => `${locale}:${key}`, { rich: (key: string) => `${locale}:${key}` }),
}))
let cookieLocale: string | undefined
jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({ get: () => (cookieLocale ? { value: cookieLocale } : undefined) })),
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const booking: BookingWithProperty = {
  id: 'b1', confirmationCode: 'RG-AAAAAA', guestName: 'Ana', guestEmail: 'ana@a.com',
  checkIn: new Date('2027-06-10'), checkOut: new Date('2027-06-14'), nights: 4, pricePerNight: 100,
  cleaningFee: 0, securityDeposit: 0, totalPrice: 400, currency: 'EUR', property: null,
}

beforeAll(() => {
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.com'
  process.env.NEXT_PUBLIC_APP_URL = 'https://stay.example'
})
beforeEach(() => {
  cookieLocale = undefined
  send.mockReset().mockResolvedValue({ error: null })
})

const sent = () => send.mock.calls[0][0] as { subject: string; react: React.ReactElement }
const emails = [
  ['confirmation', sendBookingConfirmationToGuest],
  ['check-in reminder', sendCheckInReminderToGuest],
] as const

it('reads the stored language together with the booking', () => {
  expect(EMAIL_BOOKING_SELECT).toHaveProperty('guestLocale', true)
})

describe.each(emails)('guest %s email', (_name, sendEmail) => {
  it('carries the personal signed link and never the id-only page', async () => {
    await sendEmail(booking)
    const html = renderToStaticMarkup(sent().react)
    expect(html).toContain(`href="https://stay.example/api/guest/access?token=${createGuestLinkToken(booking)}"`)
    expect(html).not.toContain('/confirmacion')
  })

  it.each([
    ['the language chosen at booking over the request cookie', 'es', 'en', undefined, 'es'],
    ['an explicit language over the stored one', 'es', undefined, 'en', 'en'],
    ['the cookie for a booking without a language', null, 'en', undefined, 'en'],
    ['Portuguese when nothing says otherwise', null, undefined, undefined, 'pt'],
  ] as const)('uses %s', async (_label, guestLocale, cookie, explicit, expected) => {
    cookieLocale = cookie
    await sendEmail({ ...booking, guestLocale }, explicit)
    expect(sent().subject.startsWith(`${expected}:`)).toBe(true)
  })
})
