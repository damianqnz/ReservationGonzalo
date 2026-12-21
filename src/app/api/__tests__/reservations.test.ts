import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET as list } from '@/app/api/reservations/route'
import { GET as getOne, PATCH } from '@/app/api/reservations/[id]/route'
import { seedTwoOwners, owner1, owner2, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(() => true) }))

const mockAuth = auth as unknown as jest.Mock
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const req = (url: string, init?: ConstructorParameters<typeof NextRequest>[1]) =>
  new NextRequest(`http://localhost${url}`, init)
const patch = (id: string, body: unknown) =>
  PATCH(req(`/api/reservations/${id}`, { method: 'PATCH', body: JSON.stringify(body) }), ctx(id))

const idsOf = (body: { data: { id: string }[] }) => body.data.map((b) => b.id).sort()

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockReset()
  jest.clearAllMocks()
})

describe('GET /api/reservations (S2)', () => {
  it('401 without a session, 403 for a guest', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await list(req('/api/reservations'))).status).toBe(401)
    mockAuth.mockResolvedValue({ user: guest })
    expect((await list(req('/api/reservations'))).status).toBe(403)
  })

  it('an owner only sees reservations of their own properties', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await list(req('/api/reservations'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.error).toBeNull()
    expect(idsOf(body)).toEqual(['b1'])
  })

  it('a propertyId filter cannot reach another owner’s reservations', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const body = await (await list(req('/api/reservations?propertyId=p2'))).json()
    expect(body.data).toEqual([])
  })

  it('an admin sees every reservation', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect(idsOf(await (await list(req('/api/reservations'))).json())).toEqual(['b1', 'b2'])
  })
})

describe('GET /api/reservations/[id] (S1)', () => {
  it('401 without a session and the booking is never read', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await getOne(req('/api/reservations/b1'), ctx('b1'))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ data: null, error: 'Unauthorized.' })
    expect(db.booking.findFirst).not.toHaveBeenCalled()
    expect(db.booking.findUnique).not.toHaveBeenCalled()
  })

  it('403 for a guest session', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    expect((await getOne(req('/api/reservations/b1'), ctx('b1'))).status).toBe(403)
  })

  it('the owner of the property gets the booking', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await getOne(req('/api/reservations/b1'), ctx('b1'))
    expect(res.status).toBe(200)
    expect((await res.json()).data.id).toBe('b1')
  })

  it('another owner gets the same 404 as for a missing id', async () => {
    mockAuth.mockResolvedValue({ user: owner2 })
    const foreign = await getOne(req('/api/reservations/b1'), ctx('b1'))
    const missing = await getOne(req('/api/reservations/nope'), ctx('nope'))
    expect(foreign.status).toBe(404)
    expect(await foreign.json()).toEqual(await missing.json())
  })

  it('an admin can read any booking', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await getOne(req('/api/reservations/b2'), ctx('b2'))).status).toBe(200)
  })
})

describe('PATCH /api/reservations/[id] (S1)', () => {
  it('401 without a session; booking untouched', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await patch('b1', { ownerNotes: 'x' })).status).toBe(401)
    expect(tables.booking[0].ownerNotes).toBeNull()
  })

  it('another owner gets 404 and the booking is not modified', async () => {
    mockAuth.mockResolvedValue({ user: owner2 })
    const res = await patch('b1', { ownerNotes: 'hijacked' })
    expect(res.status).toBe(404)
    expect(tables.booking.find((b) => b.id === 'b1')?.ownerNotes).toBeNull()
    expect(db.booking.update).not.toHaveBeenCalled()
  })

  it('the owner can update their booking', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await patch('b1', { ownerNotes: 'late arrival' })
    expect(res.status).toBe(200)
    expect(tables.booking.find((b) => b.id === 'b1')?.ownerNotes).toBe('late arrival')
  })

  it('an admin can update any booking', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await patch('b2', { ownerNotes: 'ok' })).status).toBe(200)
  })
})
