import type { ReactElement } from 'react'
import ConfirmacaoPage from '../page'
import { findGuestBookingByConfirmationProof } from '@/domains/booking/services/guestService'

jest.mock('@/domains/booking/services/guestService', () => ({
  findGuestBookingByConfirmationProof: jest.fn(),
  guestAccessCookieName: () => 'cookie',
}))
jest.mock('@/domains/booking/components/PendingPolling', () => ({ __esModule: true, default: () => null }))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }))
jest.mock('next/navigation', () => ({ redirect: jest.fn() }))
jest.mock('next-intl/server', () => ({ getTranslations: jest.fn(), getLocale: jest.fn() }))

const card = async (status: string, over: Record<string, unknown> = {}) => {
  ;(findGuestBookingByConfirmationProof as jest.Mock).mockResolvedValue({ id: 'b1', status, ...over })
  const el = (await ConfirmacaoPage({ searchParams: Promise.resolve({ bookingId: 'b1' }) })) as ReactElement<{
    children?: ReactElement
  }>
  const type = el.type as string | { name: string }
  // The polling spinner is wrapped in a plain div
  return typeof type === 'string' ? 'polling' : type.name
}

describe('confirmacion page by booking status (S3, S4)', () => {
  it.each([
    ['PENDING', 'polling'],
    ['CONFIRMED', 'ConfirmedCard'],
    ['COMPLETED', 'ConfirmedCard'],
    ['CANCELLED', 'InactiveBookingCard'],
    ['NO_SHOW', 'InactiveBookingCard'],
  ])('a %s booking renders %s, never an endless spinner once it is over', async (status, expected) => {
    expect(await card(status)).toBe(expected)
  })
})

describe('confirmacion page on an expired hold or a refund', () => {
  const ago = (ms: number) => new Date(Date.now() - ms)

  it('keeps polling right after the hold expired, then stops', async () => {
    expect(await card('PENDING', { expiresAt: ago(30_000) })).toBe('polling')
    expect(await card('PENDING', { expiresAt: ago(3 * 60_000) })).toBe('UnconfirmedCard')
  })

  it.each(['CANCELLED', 'PENDING'])('a refunded %s booking does not promise a refund', async (status) => {
    expect(await card(status, { paymentStatus: 'REFUNDED' })).toBe('RefundedCard')
  })
})
