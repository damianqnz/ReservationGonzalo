import { NextRequest } from 'next/server'
import { GET } from '../sync/route'
import { safeFetchText } from '@/domains/calendar/lib/safeFetch'

jest.mock('@/shared/lib/db', () => {
  const db = {
    iCalSync: { findMany: jest.fn(), update: jest.fn() },
    blockedDate: { findMany: async () => [], createMany: async () => ({}) },
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  }
  return { db }
})
jest.mock('@/domains/calendar/lib/safeFetch', () => ({
  ...jest.requireActual('@/domains/calendar/lib/safeFetch'),
  safeFetchText: jest.fn(),
}))

const { db } = jest.requireMock('@/shared/lib/db') as { db: { iCalSync: { findMany: jest.Mock } } }
const mockFetch = safeFetchText as jest.Mock

const calendar = (...events: string[]) => ({
  status: 200,
  body: ['BEGIN:VCALENDAR', ...events, 'END:VCALENDAR'].join('\r\n'),
})
const FEEDS: Record<string, { status: number; body: string }> = {
  good: calendar(),
  partial: calendar('BEGIN:VEVENT', 'DTSTART:someday', 'END:VEVENT'),
  down: { status: 500, body: '' },
}

beforeAll(() => {
  process.env.CRON_SECRET = 'test-secret'
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
beforeEach(() => mockFetch.mockImplementation(async (url: string) => FEEDS[url]))

it.each([
  ['there are no feeds', [], 200],
  ['every feed is read', ['good', 'good'], 200],
  ['every feed failed', ['down', 'down'], 502],
  ['some feeds failed', ['good', 'down'], 207],
  ['the only feed is partly unreadable', ['partial'], 207],
  ['one feed failed and the other is partly unreadable', ['down', 'partial'], 207],
])('answers when %s', async (_name, feeds, status) => {
  db.iCalSync.findMany.mockResolvedValue(
    feeds.map((icalUrl, i) => ({ id: `s${i}`, propertyId: 'p1', roomId: null, icalUrl, source: `S${i}` })),
  )

  const res = await GET(
    new NextRequest('http://test/api/ical/sync', { headers: { authorization: 'Bearer test-secret' } }),
  )

  expect(res.status).toBe(status)
  const body = await res.json()
  expect(body.data.total).toBe(feeds.length)
  expect(body.error).toBe(status === 502 ? 'Every calendar feed failed.' : null)
})
