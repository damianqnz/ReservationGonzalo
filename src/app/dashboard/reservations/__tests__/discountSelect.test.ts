/** @jest-environment node */
import type { ReactElement } from 'react'
import ReservationsPage from '../page'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: { booking: { findMany: jest.fn(), count: jest.fn() }, property: { findMany: jest.fn() } },
}))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn(async () => ({ user: { id: 'me', role: 'OWNER' } })) }))
jest.mock('next-intl/server', () => ({ getTranslations: jest.fn(async () => (key: string) => key) }))
jest.mock('@/domains/booking/components/SearchFilters', () => () => null)
jest.mock('@/domains/booking/components/ReservationsTable', () => () => null)
jest.mock('@/domains/booking/components/AddBookingButton', () => () => null)

it('loads the stored discount for the booking detail total', async () => {
  const findMany = db.booking.findMany as jest.Mock
  findMany.mockResolvedValue([])
  ;(db.booking.count as jest.Mock).mockResolvedValue(0)
  ;(db.property.findMany as jest.Mock).mockResolvedValue([])
  ;(await ReservationsPage({ searchParams: Promise.resolve({}) })) as ReactElement
  expect(findMany.mock.calls[0][0].select).toMatchObject({ totalPrice: true, discountAmount: true })
})
