import PropertiesPage from '@/app/dashboard/properties/page'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { owner1, admin } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: { property: { findMany: jest.fn(async () => []), count: jest.fn(async () => 30) } },
}))
jest.mock('next/navigation', () => ({ redirect: jest.fn() }))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
  getLocale: jest.fn(async () => 'en'),
}))
jest.mock('@/app/dashboard/reviews/PaginationLinks', () => ({ __esModule: true, default: () => null }))
jest.mock('@/domains/property/components/PropertyManageButton', () => ({ __esModule: true, default: () => null }))
jest.mock('@/domains/property/components/DeletePropertyButton', () => ({ __esModule: true, default: () => null }))

const mockAuth = auth as unknown as jest.Mock
const mockDb = db as unknown as { property: { findMany: jest.Mock; count: jest.Mock } }
const page = (p?: string) => PropertiesPage({ searchParams: Promise.resolve(p ? { page: p } : {}) })

beforeEach(() => {
  jest.clearAllMocks()
  mockAuth.mockResolvedValue({ user: owner1 })
})

describe('properties page pagination (S26)', () => {
  it('reads only the requested page of the owner’s properties', async () => {
    await page('2')
    const arg = mockDb.property.findMany.mock.calls[0][0]
    expect(arg.skip).toBe(12)
    expect(arg.take).toBe(12)
    expect(arg.where.ownerId).toBe('o1')
    expect(mockDb.property.count.mock.calls[0][0].where.ownerId).toBe('o1')
  })

  it('starts at the first page for a missing or invalid page param', async () => {
    await page()
    expect(mockDb.property.findMany.mock.calls[0][0].skip).toBe(0)
    mockDb.property.findMany.mockClear()
    await page('abc')
    expect(mockDb.property.findMany.mock.calls[0][0].skip).toBe(0)
  })

  it('does not scope an ADMIN', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    await page('1')
    expect(mockDb.property.findMany.mock.calls[0][0].where.ownerId).toBeUndefined()
  })
})
