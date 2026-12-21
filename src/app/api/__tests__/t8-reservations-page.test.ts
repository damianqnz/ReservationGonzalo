import ReservationsPage from '@/app/dashboard/reservations/page'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { owner1 } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findMany: jest.fn(async () => []), count: jest.fn(async () => 45) },
    property: { findMany: jest.fn(async () => []) },
  },
}))
jest.mock('next/navigation', () => ({ redirect: jest.fn() }))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
}))
jest.mock('@/domains/booking/components/SearchFilters', () => ({ __esModule: true, default: () => null }))
jest.mock('@/domains/booking/components/ReservationsTable', () => ({ __esModule: true, default: () => null }))
jest.mock('@/domains/booking/components/AddBookingButton', () => ({ __esModule: true, default: () => null }))

const mockAuth = auth as unknown as jest.Mock
const mockDb = db as unknown as { booking: { findMany: jest.Mock; count: jest.Mock } }
const render = (params: Record<string, string> = {}) =>
  ReservationsPage({ searchParams: Promise.resolve(params) })
const skipOfLastQuery = () => mockDb.booking.findMany.mock.calls[0][0].skip

beforeEach(() => {
  jest.clearAllMocks()
  mockAuth.mockResolvedValue({ user: owner1 })
})

describe('reservations page ?page= (S26)', () => {
  it('reads the requested page (20 rows per page)', async () => {
    await render({ page: '3' })
    expect(skipOfLastQuery()).toBe(40)
  })

  it.each(['abc', '0', '-2', '', '1.5x', 'NaN'])('falls back to page 1 for page=%j instead of crashing', async (page) => {
    await expect(render({ page })).resolves.toBeDefined()
    expect(skipOfLastQuery()).toBe(0)
  })

  it('defaults to page 1 without the param', async () => {
    await render()
    expect(skipOfLastQuery()).toBe(0)
  })
})
