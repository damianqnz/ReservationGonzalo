import type { ReactElement } from 'react'
import { sendReviewInvitationToGuest, type BookingWithProperty } from '../emailService'
import { verifyReviewInviteToken } from '@/domains/review/services/guestReviewService'
import { logError } from '@/shared/lib/logger'

const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next-intl', () => ({
  createTranslator: () => Object.assign((key: string) => key, { rich: (key: string) => key }),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn().mockResolvedValue({ get: () => undefined }) }))
jest.mock('../notificationService', () => ({ shouldEmailBookingOwner: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: {} }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const booking: BookingWithProperty = {
  id: 'b1',
  confirmationCode: 'RG-ABC123',
  guestName: 'Ana Silva',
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
  process.env.AUTH_SECRET = 'test-secret-for-review-link'
  process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000'
  send.mockResolvedValue({ error: null })
})

describe('review invitation email link', () => {
  it('links /review/{bookingId} with a token that verifies only for that booking', async () => {
    const result = await sendReviewInvitationToGuest(booking, 'en')
    expect(result).toEqual({ success: true })

    const { react } = send.mock.calls[0][0] as {
      react: ReactElement<{ reviewUrl: string }>
    }
    const url = new URL(react.props.reviewUrl)
    expect(url.origin).toBe('http://localhost:3000')
    expect(url.pathname).toBe('/review/b1')
    const token = url.searchParams.get('token')
    expect(token).toBeTruthy()
    expect(verifyReviewInviteToken('b1', token ?? undefined)).toBe(true)
    expect(verifyReviewInviteToken('b2', token ?? undefined)).toBe(false)
  })

  it('fails closed without sending when the signing secret is missing', async () => {
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
    try {
      const result = await sendReviewInvitationToGuest(booking, 'en')
      expect(result.success).toBe(false)
      expect(result.error).toMatch(/AUTH_SECRET/)
      expect(send).not.toHaveBeenCalled()
      expect(logError).toHaveBeenCalledWith('emailService sendReviewInvitationToGuest', expect.any(Error))
    } finally {
      process.env.AUTH_SECRET = 'test-secret-for-review-link'
    }
  })
})
