import { NotificationType } from '@/generated/prisma/client'
import {
  sendNewBookingNotificationToOwner,
  sendCheckInReminderToOwner,
  sendCheckOutReminderToOwner,
  sendUnexpectedPaymentToOwner,
  type BookingWithProperty,
} from '../emailService'
import { shouldEmailBookingOwner } from '../notificationService'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next-intl', () => ({
  createTranslator: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn().mockResolvedValue({ get: () => undefined }) }))
jest.mock('../notificationService', () => ({
  shouldEmailBookingOwner: jest.fn(),
  findBookingOwnerEmail: jest.fn(async () => process.env.OWNER_EMAIL ?? null),
}))

const mockShould = shouldEmailBookingOwner as jest.Mock

const booking: BookingWithProperty = {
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
  currency: 'EUR',
  property: null,
}

beforeEach(() => {
  jest.clearAllMocks()
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.pt'
  process.env.OWNER_EMAIL = 'owner@x.pt'
  send.mockResolvedValue({ error: null })
})

const cases = [
  ['new booking', sendNewBookingNotificationToOwner, NotificationType.NEW_BOOKING],
  ['check-in reminder', sendCheckInReminderToOwner, NotificationType.CHECK_IN_REMINDER],
  ['check-out reminder', sendCheckOutReminderToOwner, NotificationType.CHECK_OUT_REMINDER],
] as const

describe.each(cases)('owner email: %s (S13)', (_name, sender, type) => {
  it('is not sent, and reports skipped, when the owner opted out', async () => {
    mockShould.mockResolvedValue(false)
    expect(await sender(booking, 'pt')).toEqual({ success: true, skipped: true })
    expect(mockShould).toHaveBeenCalledWith('b1', type)
    expect(send).not.toHaveBeenCalled()
  })

  it('is sent when the owner allows it', async () => {
    mockShould.mockResolvedValue(true)
    expect(await sender(booking, 'pt')).toEqual({ success: true })
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('sendUnexpectedPaymentToOwner', () => {
  it('is sent whatever the owner preferences say', async () => {
    mockShould.mockResolvedValue(false)
    await expect(sendUnexpectedPaymentToOwner(booking, 8000)).resolves.toEqual({ success: true })
    expect(send).toHaveBeenCalledTimes(1)
  })
})
