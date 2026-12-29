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

const card = async (status: string) => {
  ;(findGuestBookingByConfirmationProof as jest.Mock).mockResolvedValue({ id: 'b1', status })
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
