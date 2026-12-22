import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET } from '@/app/api/notifications/route'
import { listNotifications } from '@/domains/notification/services/notificationService'
import { owner1, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))

// 50 notifications, newest first; the fake honours `skip`/`take` like the real service
jest.mock('@/domains/notification/services/notificationService', () => {
  const all = Array.from({ length: 50 }, (_, i) => ({ id: `n${i}` }))
  return {
    listNotifications: jest.fn(async (_userId: string, { skip = 0, take = 20 }: { skip?: number; take?: number }) => ({
      items: all.slice(skip, skip + take),
      unreadCount: 7,
      total: all.length,
    })),
    getUnreadCount: jest.fn(async () => 7),
  }
})

const mockAuth = auth as unknown as jest.Mock
const req = (qs = '') => new NextRequest(`http://localhost/api/notifications${qs}`)
const ids = (b: { data: { items: { id: string }[] } }) => b.data.items.map((i) => i.id)

beforeEach(() => mockAuth.mockResolvedValue({ user: owner1 }))

describe('GET /api/notifications pagination (S26)', () => {
  it('returns the first page with hasMore', async () => {
    const body = await (await GET(req('?page=1&pageSize=20'))).json()
    expect(ids(body)).toHaveLength(20)
    expect(ids(body)[0]).toBe('n0')
    expect(body.data).toMatchObject({ page: 1, pageSize: 20, hasMore: true, unreadCount: 7 })
    expect(body.error).toBeNull()
  })

  it('returns only the requested later page', async () => {
    const body = await (await GET(req('?page=2&pageSize=20'))).json()
    expect(ids(body)[0]).toBe('n20')
    expect(ids(body)).toHaveLength(20)
    expect(body.data.hasMore).toBe(true)
  })

  it('reports hasMore=false on the last page', async () => {
    const body = await (await GET(req('?page=3&pageSize=20'))).json()
    expect(ids(body)).toHaveLength(10)
    expect(body.data.hasMore).toBe(false)
  })

  it('asks the service for exactly one page (skip/take), never for the rows before it', async () => {
    await GET(req('?page=3&pageSize=20'))
    expect(listNotifications).toHaveBeenLastCalledWith('o1', { skip: 40, take: 20 })
  })

  it('keeps the legacy ?limit= contract used by the topbar', async () => {
    const body = await (await GET(req('?limit=5'))).json()
    expect(ids(body)).toEqual(['n0', 'n1', 'n2', 'n3', 'n4'])
    expect(body.data.unreadCount).toBe(7)
  })

  it('still rejects guests with 403', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    expect((await GET(req('?page=1'))).status).toBe(403)
  })
})
