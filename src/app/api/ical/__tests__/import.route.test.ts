import { NextRequest } from 'next/server'
import { POST } from '../import/route'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { syncExternalCalendar } from '@/domains/calendar/services/icalService'
import { RemoteFeedError, SafeFetchError } from '@/domains/calendar/lib/safeFetch'
import { lookup } from 'node:dns/promises'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    room: { findFirst: jest.fn() },
    iCalSync: { create: jest.fn(), delete: jest.fn(), findFirst: jest.fn() },
  },
}))
jest.mock('@/domains/calendar/services/icalService', () => ({
  syncExternalCalendar: jest.fn(),
  unreadableWarning: (count: number) => `${count} unreadable`,
}))
jest.mock('node:dns/promises', () => ({ lookup: jest.fn() }))

const mockAuth = auth as jest.Mock
const mockDb = db as unknown as {
  property: { findUnique: jest.Mock }
  room: { findFirst: jest.Mock }
  iCalSync: { create: jest.Mock; delete: jest.Mock; findFirst: jest.Mock }
}
const mockSync = syncExternalCalendar as jest.Mock
const mockLookup = lookup as unknown as jest.Mock

function post(body: unknown) {
  return POST(
    new NextRequest('http://localhost/api/ical/import', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
  )
}

const valid = {
  propertyId: 'prop-1',
  source: 'Airbnb',
  icalUrl: 'https://www.airbnb.com/calendar/ical/1.ics',
}

beforeEach(() => {
  jest.clearAllMocks()
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockDb.property.findUnique.mockResolvedValue({ ownerId: 'owner-1' })
  mockLookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }])
  mockDb.iCalSync.create.mockResolvedValue({ id: 'sync-1' })
  mockSync.mockResolvedValue({ syncedDates: 4, source: 'Airbnb' })
  mockDb.iCalSync.delete.mockResolvedValue({ id: 'sync-1' })
  mockDb.iCalSync.findFirst.mockResolvedValue(null)
})

function expectNothingWritten() {
  expect(mockDb.iCalSync.create).not.toHaveBeenCalled()
  expect(mockSync).not.toHaveBeenCalled()
}

describe('POST /api/ical/import', () => {
  it('creates the sync for a public https URL (201)', async () => {
    const res = await post(valid)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ data: { syncId: 'sync-1', syncedDates: 4 }, error: null })
  })

  it('rejects http URLs with 400 and writes nothing', async () => {
    const res = await post({ ...valid, icalUrl: 'http://www.airbnb.com/a.ics' })
    expect(res.status).toBe(400)
    expectNothingWritten()
  })

  it.each([
    'https://169.254.169.254/latest/meta-data/',
    'https://127.0.0.1/a.ics',
    'https://[::1]/a.ics',
    'https://10.0.0.1/a.ics',
  ])('rejects %s with 400 and writes nothing', async (icalUrl) => {
    const res = await post({ ...valid, icalUrl })
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expectNothingWritten()
  })

  it('rejects a hostname that resolves to a private address with 400', async () => {
    mockLookup.mockResolvedValue([{ address: '10.0.0.7', family: 4 }])
    const res = await post({ ...valid, icalUrl: 'https://evil.example/a.ics' })
    expect(res.status).toBe(400)
    expectNothingWritten()
  })

  it('rejects a roomId that belongs to another property with 404 and writes nothing', async () => {
    mockDb.room.findFirst.mockResolvedValue(null)
    const res = await post({ ...valid, roomId: 'room-of-someone-else' })
    expect(res.status).toBe(404)
    expect(mockDb.room.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'room-of-someone-else', propertyId: 'prop-1' } }),
    )
    expectNothingWritten()
  })

  it('accepts a roomId that belongs to the property', async () => {
    mockDb.room.findFirst.mockResolvedValue({ id: 'room-1' })
    const res = await post({ ...valid, roomId: 'room-1' })
    expect(res.status).toBe(201)
    expect(mockSync).toHaveBeenCalledWith('prop-1', 'room-1', valid.icalUrl, 'Airbnb', 'sync-1')
  })

  it('removes the sync record and returns 400 when a redirect hop is rejected', async () => {
    mockSync.mockRejectedValue(new SafeFetchError('Redirect target is not allowed.'))
    const res = await post(valid)
    expect(res.status).toBe(400)
    expect(mockDb.iCalSync.delete).toHaveBeenCalledWith({ where: { id: 'sync-1' } })
  })

  it('keeps the sync row and returns 504 on a transport timeout (R3-001/R3-005)', async () => {
    mockSync.mockRejectedValue(new SafeFetchError('Request timed out.', 'timeout'))
    const res = await post(valid)
    expect(res.status).toBe(504)
    expect(await res.json()).toEqual({ data: null, error: 'Request timed out.' })
    expect(mockDb.iCalSync.delete).not.toHaveBeenCalled()
  })

  it('keeps the sync row and returns 502 on a size abort (R3-001)', async () => {
    mockSync.mockRejectedValue(new SafeFetchError('Response exceeds the 2097152 byte limit.', 'size'))
    const res = await post(valid)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/byte limit/)
    expect(mockDb.iCalSync.delete).not.toHaveBeenCalled()
  })

  it('keeps the sync row and returns 502 when the remote feed answers non-2xx (R3-005)', async () => {
    mockSync.mockRejectedValue(new RemoteFeedError(500))
    const res = await post(valid)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/HTTP 500/)
    expect(mockDb.iCalSync.delete).not.toHaveBeenCalled()
  })

  it('keeps the sync row and returns 502 on a DNS failure during sync', async () => {
    mockSync.mockRejectedValue(new SafeFetchError('Host could not be resolved.', 'dns'))
    const res = await post(valid)
    expect(res.status).toBe(502)
    expect(mockDb.iCalSync.delete).not.toHaveBeenCalled()
  })

  it('returns 502, not 400, when the hostname cannot be resolved at validation time', async () => {
    mockLookup.mockRejectedValue(new Error('ENOTFOUND evil.example'))
    const res = await post(valid)
    expect(res.status).toBe(502)
    expectNothingWritten()
  })

  it('keeps the existing auth rules (401 without session, 403 for a foreign property)', async () => {
    mockAuth.mockResolvedValueOnce(null)
    expect((await post(valid)).status).toBe(401)

    mockDb.property.findUnique.mockResolvedValue({ ownerId: 'someone-else' })
    expect((await post(valid)).status).toBe(403)
    expectNothingWritten()
  })
})

describe('POST /api/ical/import for a calendar already connected ("sync now")', () => {
  const existing = { id: 'sync-0', source: 'Airbnb' }
  const connected = (row: typeof existing) =>
    mockDb.iCalSync.findFirst.mockImplementation(async ({ where }) =>
      where.icalUrl === undefined || where.icalUrl === valid.icalUrl ? row : null,
    )

  it('re-syncs the existing record instead of adding another one', async () => {
    connected(existing)
    const res = await post(valid)
    expect(res.status).toBe(200)
    expect((await res.json()).data).toEqual({ syncId: 'sync-0', syncedDates: 4 })
    expect(mockDb.iCalSync.create).not.toHaveBeenCalled()
    expect(mockSync).toHaveBeenCalledWith('prop-1', null, valid.icalUrl, 'Airbnb', 'sync-0')
  })

  it('never deletes the existing record on a policy failure', async () => {
    connected(existing)
    mockSync.mockRejectedValue(new SafeFetchError('Redirect target is not allowed.'))
    expect((await post(valid)).status).toBe(400)
    expect(mockDb.iCalSync.delete).not.toHaveBeenCalled()
  })

  it('refuses a second URL under the same name with 409 and writes nothing', async () => {
    connected(existing)
    const res = await post({ ...valid, icalUrl: 'https://www.airbnb.com/calendar/ical/2.ics' })
    expect(res.status).toBe(409)
    expectNothingWritten()
  })
})

describe('POST /api/ical/import reporting', () => {
  it('passes on the warning when some events could not be read', async () => {
    mockSync.mockResolvedValue({ syncedDates: 4, source: 'Airbnb', unreadable: 2 })
    const res = await post(valid)
    expect(res.status).toBe(201)
    expect((await res.json()).data).toEqual({ syncId: 'sync-1', syncedDates: 4, warning: '2 unreadable' })
  })

  it('keeps the feed URL out of the logs', async () => {
    mockSync.mockRejectedValue(new Error(`Invalid value for icalUrl: "${valid.icalUrl}?s=SECRET"`))
    const log = jest.spyOn(console, 'error').mockImplementation(() => {})
    expect((await post(valid)).status).toBe(500)
    expect(JSON.stringify(log.mock.calls)).toContain('[url]')
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET')
    log.mockRestore()
  })
})
