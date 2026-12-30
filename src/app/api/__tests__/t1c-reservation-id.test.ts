import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET as getOne, PATCH } from '@/app/api/reservations/[id]/route'
import { logError } from '@/shared/lib/logger'
import { seedTwoOwners, owner1, owner2 } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const get = (id: string) => getOne(new NextRequest(`http://localhost/api/reservations/${id}`), ctx(id))
const patch = (id: string, body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/reservations/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    ctx(id),
  )

const UNEXPECTED = { data: null, error: 'An unexpected error occurred.' }

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockReset()
  jest.clearAllMocks()
})

describe('GET /api/reservations/[id] — failures keep the { data, error } contract (L11 R4-1)', () => {
  it('answers 500 { data: null, error } and logs when the session lookup throws', async () => {
    const failure = new Error('session store down')
    mockAuth.mockRejectedValue(failure)
    const res = await get('b1')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('reservations/[id]:GET', failure)
  })

  it('answers 500 { data: null, error } and logs when the booking query fails', async () => {
    const failure = new Error('db down')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.booking.findFirst as jest.Mock).mockRejectedValueOnce(failure)
    const res = await get('b1')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('reservations/[id]:GET', failure)
  })

  it('still answers 404 to another owner and 200 to the owner (preserved)', async () => {
    mockAuth.mockResolvedValue({ user: owner2 })
    expect((await get('b1')).status).toBe(404)
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await get('b1')).status).toBe(200)
  })
})

describe('PATCH /api/reservations/[id] — failures keep the { data, error } contract (L11 R4-1)', () => {
  it('answers 500 { data: null, error }, logs, and leaves the booking untouched when the ownership check fails', async () => {
    const failure = new Error('db down')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.booking.findFirst as jest.Mock).mockRejectedValueOnce(failure)
    const res = await patch('b1', { ownerNotes: 'x' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('reservations/[id]:PATCH', failure)
    expect(db.booking.update).not.toHaveBeenCalled()
    expect(tables.booking.find((b) => b.id === 'b1')?.ownerNotes).toBeNull()
  })

  it('answers 500 { data: null, error } and logs when the session lookup throws', async () => {
    const failure = new Error('session store down')
    mockAuth.mockRejectedValue(failure)
    const res = await patch('b1', { ownerNotes: 'x' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('reservations/[id]:PATCH', failure)
  })

  it('logs an update failure through logError and answers 500', async () => {
    const failure = new Error('write failed')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.booking.update as jest.Mock).mockRejectedValueOnce(failure)
    const res = await patch('b1', { ownerNotes: 'x' })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('reservations/[id]:PATCH', failure)
  })

  it('still 404s another owner without modifying the booking, and 400s a bad body (preserved)', async () => {
    mockAuth.mockResolvedValue({ user: owner2 })
    expect((await patch('b1', { ownerNotes: 'hijacked' })).status).toBe(404)
    expect(tables.booking.find((b) => b.id === 'b1')?.ownerNotes).toBeNull()
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await PATCH(
      new NextRequest('http://localhost/api/reservations/b1', { method: 'PATCH', body: '{nope' }),
      ctx('b1'),
    )
    expect(res.status).toBe(400)
  })
})
