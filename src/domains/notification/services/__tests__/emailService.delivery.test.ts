import { EMAIL_TIMEOUT_MS, sendCheckInReminderToGuest, type BookingWithProperty } from '../emailService'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next-intl', () => ({
  createTranslator: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn().mockResolvedValue({ get: () => undefined }) }))
jest.mock('../notificationService', () => ({}))

const booking = {
  id: 'b1',
  confirmationCode: 'RG-ABC123',
  guestName: 'Guest',
  guestEmail: 'g@x.pt',
  checkIn: new Date('2027-01-10'),
  checkOut: new Date('2027-01-12'),
  property: null,
} as unknown as BookingWithProperty

beforeEach(() => {
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.pt'
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => jest.useRealTimers())

describe('email delivery', () => {
  it('reports TIMEOUT when Resend never answers', async () => {
    jest.useFakeTimers()
    send.mockReturnValue(new Promise(() => {}))
    const result = sendCheckInReminderToGuest(booking, 'en', 'key')
    await jest.advanceTimersByTimeAsync(EMAIL_TIMEOUT_MS)
    expect(await result).toMatchObject({ success: false, reason: 'TIMEOUT' })
  })

  it('reports NOT_CONFIGURED without a sender address', async () => {
    delete process.env.RESEND_FROM_EMAIL
    send.mockClear()
    expect(await sendCheckInReminderToGuest(booking, 'en')).toMatchObject({ success: false, reason: 'NOT_CONFIGURED' })
    expect(send).not.toHaveBeenCalled()
  })
})
