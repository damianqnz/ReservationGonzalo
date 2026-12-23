import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { POST as block } from '@/app/api/calendar/block/route'
import { DELETE as unblock } from '@/app/api/calendar/block/[id]/route'
import { seedTwoOwners, owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const post = (body: unknown) =>
  block(new NextRequest('http://localhost/api/calendar/block', { method: 'POST', body: JSON.stringify(body) }))
const del = (id: string, type?: string) =>
  unblock(
    new NextRequest(`http://localhost/api/calendar/block/${id}${type ? `?type=${type}` : ''}`, { method: 'DELETE' }),
    { params: Promise.resolve({ id }) },
  )
const range = { startDate: '2026-08-01', endDate: '2026-08-03' }

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockReset()
  jest.clearAllMocks()
})

describe('POST /api/calendar/block (S8)', () => {
  it('401 / 403 for anonymous and guest callers', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await post({ propertyId: 'p1', ...range })).status).toBe(401)
    mockAuth.mockResolvedValue({ user: guest })
    expect((await post({ propertyId: 'p1', ...range })).status).toBe(403)
  })

  it('blocks dates on an owned property', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post({ propertyId: 'p1', ...range })
    expect(res.status).toBe(201)
    expect((await res.json()).data.count).toBe(3)
  })

  it('refuses another owner’s property and creates nothing', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const before = tables.blockedDate.length
    expect((await post({ propertyId: 'p2', ...range })).status).toBe(404)
    expect(tables.blockedDate).toHaveLength(before)
  })

  it('refuses a roomId of another owner’s room and creates nothing', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const before = tables.roomBlockedDate.length
    expect((await post({ propertyId: 'p1', roomId: 'r2', ...range })).status).toBe(404)
    expect(tables.roomBlockedDate).toHaveLength(before)
  })

  it('refuses a room that is not part of the given property', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await post({ propertyId: 'p1', roomId: 'r2', ...range })).status).toBe(404)
  })

  it('blocks an owned room', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post({ propertyId: 'p1', roomId: 'r1', ...range })
    expect(res.status).toBe(201)
    expect(tables.roomBlockedDate.filter((r) => r.roomId === 'r1')).toHaveLength(4)
  })

  it('an admin may block any property', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await post({ propertyId: 'p2', ...range })).status).toBe(201)
  })
})

describe('DELETE /api/calendar/block/[id] (S8)', () => {
  it('401 without a session', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await del('bd1')).status).toBe(401)
    expect(tables.blockedDate).toHaveLength(2)
  })

  it('refuses another owner’s block (property and room) and keeps it', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await del('bd2')).status).toBe(404)
    expect((await del('rbd2', 'room')).status).toBe(404)
    expect(tables.blockedDate.map((b) => b.id)).toContain('bd2')
    expect(tables.roomBlockedDate.map((b) => b.id)).toContain('rbd2')
  })

  it('deletes the caller’s own blocks', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await del('bd1')).status).toBe(200)
    expect((await del('rbd1', 'room')).status).toBe(200)
    expect(tables.blockedDate.map((b) => b.id)).not.toContain('bd1')
    expect(tables.roomBlockedDate.map((b) => b.id)).not.toContain('rbd1')
  })

  it('an admin may delete any block', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await del('bd2')).status).toBe(200)
  })
})

describe('calendar block failures keep the { data, error } contract (L11 R4-1)', () => {
  const UNEXPECTED = { data: null, error: 'An unexpected error occurred.' }

  it('POST: a failing property ownership query answers 500, logs, and creates nothing', async () => {
    const failure = new Error('db down')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.property.findFirst as jest.Mock).mockRejectedValueOnce(failure)
    const res = await post({ propertyId: 'p1', ...range })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('calendar/block:POST', failure)
    expect(db.blockedDate.createMany).not.toHaveBeenCalled()
  })

  it('POST: a failing room ownership query answers 500 and creates nothing', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.room.findFirst as jest.Mock).mockRejectedValueOnce(new Error('db down'))
    const res = await post({ propertyId: 'p1', roomId: 'r1', ...range })
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(db.roomBlockedDate.createMany).not.toHaveBeenCalled()
  })

  it('POST: a failing write is logged through logError', async () => {
    const failure = new Error('write failed')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.blockedDate.createMany as jest.Mock).mockRejectedValueOnce(failure)
    const res = await post({ propertyId: 'p1', ...range })
    expect(res.status).toBe(500)
    expect(logError).toHaveBeenCalledWith('calendar/block:POST', failure)
  })

  it('DELETE: a failing ownership query answers 500, logs, and keeps the block', async () => {
    const failure = new Error('db down')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.blockedDate.findFirst as jest.Mock).mockRejectedValueOnce(failure)
    const res = await del('bd1')
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual(UNEXPECTED)
    expect(logError).toHaveBeenCalledWith('calendar/block/[id]:DELETE', failure)
    expect(db.blockedDate.delete).not.toHaveBeenCalled()
    expect(tables.blockedDate.map((b) => b.id)).toContain('bd1')
  })
})
