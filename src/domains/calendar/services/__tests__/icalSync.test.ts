import { deleteCalendarSync, syncAllCalendars, syncExternalCalendar } from '../icalService'
import { safeFetchText } from '@/domains/calendar/lib/safeFetch'
import { formatBlockReason } from '@/domains/calendar/lib/blockReasons'
import { POST as blockDates } from '@/app/api/calendar/block/route'
import { DELETE as unblockDate } from '@/app/api/calendar/block/[id]/route'
import { NextRequest } from 'next/server'

type Row = { id: string; date?: Date; reason?: string | null; [key: string]: unknown }

jest.mock('@/shared/lib/db', () => {
  const tables: Record<string, Row[]> = { blockedDate: [], roomBlockedDate: [], iCalSync: [] }
  let seq = 0
  type Where = Record<string, unknown>
  const match = (row: Row, where: Where) =>
    Object.entries(where).every(([key, cond]) => {
      if (cond && typeof cond === 'object') {
        if ('startsWith' in cond) return String(row[key]).startsWith(String(cond.startsWith))
        if ('in' in cond) return (cond.in as unknown[]).some((v) => Number.isNaN(Number(v)) ? v === row[key] : Number(v) === Number(row[key]))
      }
      return row[key] === cond
    })
  const delegate = (name: string) => ({
    findMany: async ({ where = {} }: { where?: Where } = {}) => tables[name].filter((r) => match(r, where)).map((r) => ({ ...r })),
    count: async ({ where }: { where: Where }) => tables[name].filter((r) => match(r, where)).length,
    createMany: async ({ data }: { data: Row[] }) => {
      const before = tables[name].length
      for (const d of data) {
        const clash = tables[name].some(
          (r) => r.roomId === d.roomId && r.propertyId === d.propertyId && r.date?.getTime() === d.date?.getTime(),
        )
        if (!clash) tables[name].push({ ...d, id: `n${++seq}` })
      }
      return { count: tables[name].length - before }
    },
    deleteMany: async ({ where }: { where: Where }) => {
      tables[name] = tables[name].filter((r) => !match(r, where))
    },
    updateMany: async ({ where, data }: { where: Where; data: Row }) => {
      tables[name].filter((r) => match(r, where)).forEach((r) => Object.assign(r, data))
    },
    update: async ({ where, data }: { where: Where; data: Row }) => {
      Object.assign(tables[name].find((r) => match(r, where))!, data)
    },
    delete: async ({ where }: { where: Where }) => {
      tables[name] = tables[name].filter((r) => !match(r, where))
    },
  })
  const db = {
    blockedDate: delegate('blockedDate'),
    roomBlockedDate: delegate('roomBlockedDate'),
    iCalSync: delegate('iCalSync'),
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  }
  return { db, tables }
})
jest.mock('@/shared/lib/authz', () => ({
  requireRole: async () => ({ ok: true, user: { id: 'u1', role: 'OWNER' } }),
  assertPropertyAccess: async () => ({ ok: true }),
  assertRoomAccess: async () => ({ ok: true, room: { propertyId: 'p1' } }),
  assertBlockedDateAccess: async () => ({ ok: true }),
}))
jest.mock('@/domains/calendar/lib/safeFetch', () => ({
  ...jest.requireActual('@/domains/calendar/lib/safeFetch'),
  safeFetchText: jest.fn(),
}))

const { tables } = jest.requireMock('@/shared/lib/db') as { tables: Record<string, Row[]> }
const mockFetch = safeFetchText as jest.Mock

const plus = (days: number) => {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days))
}
const ymd = (days: number) => plus(days).toISOString().slice(0, 10).replace(/-/g, '')

/** Serves a feed blocking the given [fromDay, toDay) offsets. */
function serve(...ranges: Array<[number, number]>) {
  const events = ranges.flatMap(([from, to]) => [
    'BEGIN:VEVENT',
    `DTSTART;VALUE=DATE:${ymd(from)}`,
    `DTEND;VALUE=DATE:${ymd(to)}`,
    'END:VEVENT',
  ])
  mockFetch.mockResolvedValue({ status: 200, body: ['BEGIN:VCALENDAR', ...events, 'END:VCALENDAR'].join('\r\n') })
}

const sync = (id: string, source: string, roomId: string | null = null) => {
  if (!tables.iCalSync.some((r) => r.id === id)) tables.iCalSync.push({ id, propertyId: 'p1', roomId, source })
  return syncExternalCalendar('p1', roomId, 'https://a.test/a.ics', source, id)
}
const remove = (id: string) => deleteCalendarSync(tables.iCalSync.find((r) => r.id === id) as never)

const state = (table = 'blockedDate') =>
  Object.fromEntries(
    tables[table].map((r) => [Math.round((r.date!.getTime() - plus(0).getTime()) / 86_400_000), r.reason]),
  )

beforeEach(() => {
  tables.iCalSync = []
  tables.roomBlockedDate = []
  tables.blockedDate = [{ id: 'manual', propertyId: 'p1', date: plus(3), reason: 'owner_use' }]
})

describe('re-sync', () => {
  it('moves and removes nights, is idempotent and keeps manual blocks', async () => {
    serve([1, 5])
    await sync('a', 'Airbnb')
    await sync('a', 'Airbnb')
    expect(state()).toEqual({ 1: 'Sync: Airbnb', 2: 'Sync: Airbnb', 3: 'owner_use', 4: 'Sync: Airbnb' })

    serve([6, 7])
    await sync('a', 'Airbnb')
    expect(state()).toEqual({ 3: 'owner_use', 6: 'Sync: Airbnb' })
  })

  it('keeps a night another calendar still reports, even if that calendar then fails', async () => {
    serve([1, 3])
    await sync('a', 'Airbnb')
    serve([2, 4])
    await sync('b', 'Booking')
    expect(state()[2]).toBe('Sync: Airbnb + Booking')

    serve()
    await sync('a', 'Airbnb')
    mockFetch.mockResolvedValue({ status: 200, body: '<html></html>' })
    await expect(sync('b', 'Booking')).rejects.toThrow('valid iCalendar')

    expect(state()).toEqual({ 2: 'Sync: Booking', 3: 'owner_use' })
  })

  it('writes room nights to room blocks only', async () => {
    serve([1, 2])
    await sync('r', 'Airbnb', 'room-1')
    expect(state('roomBlockedDate')).toEqual({ 1: 'Sync: Airbnb' })
    expect(state()).toEqual({ 3: 'owner_use' })
  })
})

describe('deleteCalendarSync', () => {
  it('releases only the nights of the removed calendar', async () => {
    serve([1, 3])
    await sync('a', 'Airbnb')
    serve([2, 5])
    await sync('b', 'Booking')

    await remove('a')

    expect(tables.iCalSync.map((r) => r.id)).toEqual(['b'])
    expect(state()).toEqual({ 2: 'Sync: Booking', 3: 'owner_use', 4: 'Sync: Booking' })
  })

  it('keeps the nights while a duplicate row of the same calendar remains', async () => {
    serve([1, 2])
    await sync('a', 'Airbnb')
    await sync('a-duplicate', 'Airbnb')

    await remove('a')

    expect(state()).toEqual({ 1: 'Sync: Airbnb', 3: 'owner_use' })
  })
})

describe('a complete feed with one unreadable event', () => {
  it('adds the readable nights, frees nothing and reports the problem', async () => {
    serve([1, 3])
    await sync('a', 'Airbnb')

    mockFetch.mockResolvedValue({
      status: 200,
      body: [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT', `DTSTART;VALUE=DATE:${ymd(5)}`, `DTEND;VALUE=DATE:${ymd(6)}`, 'END:VEVENT',
        'BEGIN:VEVENT', 'DTSTART:someday', 'END:VEVENT',
        'BEGIN:VEVENT', `DTSTART;VALUE=DATE:${ymd(8)}`, `DTEND;VALUE=DATE:${ymd(8)}`, 'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
    })
    const result = await sync('a', 'Airbnb')

    expect(result).toMatchObject({ syncedDates: 2, unreadable: 2 })
    expect(state()).toEqual({ 1: 'Sync: Airbnb', 2: 'Sync: Airbnb', 3: 'owner_use', 5: 'Sync: Airbnb', 8: 'Sync: Airbnb' })
  })
})

describe('a manual block over synced nights', () => {
  const iso = (days: number) => plus(days).toISOString().slice(0, 10)
  const block = async (from: number, to: number, roomId?: string, reason: string | null = 'maintenance') => {
    const body = { propertyId: 'p1', startDate: iso(from), endDate: iso(to), reason: reason ?? undefined, roomId }
    const res = await blockDates(
      new NextRequest('http://test/api/calendar/block', { method: 'POST', body: JSON.stringify(body) }),
    )
    return { status: res.status, body: await res.json() }
  }

  it.each([
    ['the whole property', undefined, 'blockedDate'],
    ['a room', 'room-1', 'roomBlockedDate'],
  ])('stays on %s after the event is cancelled and the calendar removed', async (_name, roomId, table) => {
    tables.blockedDate = []
    serve([1, 4])
    await sync('a', 'Airbnb', roomId ?? null)
    serve([1, 4])
    await sync('b', 'Booking', roomId ?? null)

    expect(await block(2, 4, roomId)).toEqual({ status: 201, body: { data: { count: 3 }, error: null } })
    expect(formatBlockReason(state(table)[2] as string, (k) => k)).toBe('Sync: Airbnb + Booking · reasons.maintenance')
    expect(state(table)[1]).toBe('Sync: Airbnb + Booking')

    // A later sync keeps both claims
    serve([1, 4])
    await sync('a', 'Airbnb', roomId ?? null)
    serve()
    await sync('a', 'Airbnb', roomId ?? null)
    expect(formatBlockReason(state(table)[2] as string, (k) => k)).toBe('Sync: Booking · reasons.maintenance')
    await remove('b')

    expect(state(table)).toEqual({ 2: 'maintenance', 3: 'maintenance', 4: 'maintenance' })
  })

  it('stays without a reason too', async () => {
    serve([1, 2])
    await sync('a', 'Airbnb')
    await block(1, 1, undefined, null)
    await remove('a')
    expect(state()).toEqual({ 1: null, 3: 'owner_use' })
  })

  it('can still be unblocked by the host', async () => {
    serve([1, 2])
    await sync('a', 'Airbnb')
    await block(1, 1)
    const row = tables.blockedDate.find((r) => r.date!.getTime() === plus(1).getTime())!

    const res = await unblockDate(new NextRequest(`http://test/api/calendar/block/${row.id}?type=property`), {
      params: Promise.resolve({ id: row.id }),
    })

    expect(res.status).toBe(200)
    expect(state()).toEqual({ 3: 'owner_use' })
  })
})

describe('syncAllCalendars reporting', () => {
  it('names a failed feed by sync id and source, never by its secret URL', async () => {
    const secret = 'https://a.test/calendar/1.ics?s=SECRET-TOKEN'
    tables.iCalSync = [{ id: 'sync-9', propertyId: 'p1', roomId: null, source: 'Airbnb', icalUrl: secret }]
    mockFetch.mockRejectedValue(new Error(`request to ${secret} failed`))
    const log = jest.spyOn(console, 'error').mockImplementation(() => {})

    const result = await syncAllCalendars()

    expect(result).toMatchObject({ failed: 1, errors: ['[Airbnb] sync sync-9: request to [url] failed'] })
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET')
    expect(JSON.stringify(log.mock.calls)).toContain('sync-9')
    log.mockRestore()
  })
})
