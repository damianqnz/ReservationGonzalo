import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET as list, POST as create } from '@/app/api/reservations/route'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { createReservation } from '@/domains/booking/services/reservationService'
import {
  assertBookingsOpen,
  MaintenanceModeError,
} from '@/domains/settings/services/settingsService'
import { GET as getOne, PATCH } from '@/app/api/reservations/[id]/route'
import { logError } from '@/shared/lib/logger'
import { seedTwoOwners, owner1, owner2, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/domains/booking/services/reservationService', () => ({
  ...jest.requireActual('@/domains/booking/services/reservationService'),
  createReservation: jest.fn(),
}))
jest.mock('@/domains/settings/services/settingsService', () => ({
  ...jest.requireActual('@/domains/settings/services/settingsService'),
  assertBookingsOpen: jest.fn(),
}))

const mockAuth = auth as unknown as jest.Mock
const mockLimit = checkRateLimit as jest.Mock
const mockCreate = createReservation as jest.Mock
const mockOpen = assertBookingsOpen as jest.Mock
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
  mockLimit.mockResolvedValue(true)
  mockOpen.mockResolvedValue(undefined)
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

describe('POST /api/reservations (S16 rate limit, F4 maintenance)', () => {
  const validBody = {
    propertyId: 'p1',
    checkIn: '2026-06-01',
    checkOut: '2026-06-03',
    guestName: 'Ana A',
    guestEmail: 'ana@a.com',
    guestCount: 2,
    guestCountry: 'PT',
    acceptedTerms: true,
    acceptedPrivacy: true,
  }
  const post = (headers: Record<string, string> = {}) =>
    create(
      req('/api/reservations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(validBody),
      }),
    )

  it('creates the reservation (201) when the limiter and maintenance mode allow it', async () => {
    mockCreate.mockResolvedValue({ id: 'new' })
    const res = await post()
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ data: { id: 'new' }, error: null })
  })

  it('limits 10 requests / 15 min keyed by the last x-forwarded-for hop, not the spoofable first', async () => {
    mockCreate.mockResolvedValue({ id: 'new' })
    await post({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })
    expect(mockLimit).toHaveBeenCalledWith('reservations:203.0.113.7', 10, 15 * 60 * 1000)
  })

  it('answers 429 when the limit is exceeded, without checking maintenance or creating anything', async () => {
    mockLimit.mockResolvedValue(false)
    const res = await post()
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({
      data: null,
      error: 'Too many requests. Please try again later.',
    })
    expect(mockOpen).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('answers 503 with the maintenance message and creates nothing while maintenance mode is on', async () => {
    mockOpen.mockRejectedValue(new MaintenanceModeError())
    const res = await post()
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({
      data: null,
      error: 'The site is under maintenance. New bookings are temporarily unavailable.',
    })
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('answers 500 (not 503) when the maintenance check itself fails', async () => {
    const failure = new Error('db down')
    mockOpen.mockRejectedValue(failure)
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'An unexpected error occurred.' })
    expect(mockCreate).not.toHaveBeenCalled()
    expect(logError).toHaveBeenCalledWith('reservations:maintenance', failure)
  })

  it('still rejects an invalid body with 400 and creates nothing', async () => {
    const res = await create(
      req('/api/reservations', { method: 'POST', body: JSON.stringify({ propertyId: 'p1' }) }),
    )
    expect(res.status).toBe(400)
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('forwards adults and children, with guestCount as their total (S5)', async () => {
    mockCreate.mockResolvedValue({ id: 'new' })
    const res = await create(
      req('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({ ...validBody, adults: 2, children: 1, guestCount: 3 }),
      }),
    )
    expect(res.status).toBe(201)
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ adults: 2, children: 1, guestCount: 3 }),
    )
  })

  it('rejects a guestCount that is not adults + children with 400 and creates nothing', async () => {
    const res = await create(
      req('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({ ...validBody, adults: 2, children: 1, guestCount: 2 }),
      }),
    )
    expect(res.status).toBe(400)
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('answers a clean 400 when the property does not accept children (never a 500)', async () => {
    mockCreate.mockRejectedValue(
      Object.assign(new Error('This property does not accept children'), {
        code: 'CHILDREN_NOT_ALLOWED',
        status: 400,
      }),
    )
    const res = await create(
      req('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({ ...validBody, adults: 1, children: 1, guestCount: 2 }),
      }),
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      data: null,
      error: 'This property does not accept children',
    })
  })
})

describe('reservations route failures are reported through logError (L11)', () => {
  it('maps an availability conflict to a clean 409 with the conflict message, never a 500', async () => {
    mockCreate.mockRejectedValue(
      Object.assign(new Error('The selected option is not available for these dates'), {
        code: 'UNAVAILABLE',
        status: 409,
      }),
    )
    const res = await create(
      req('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: 'p1',
          checkIn: '2026-06-01',
          checkOut: '2026-06-03',
          guestName: 'Ana A',
          guestEmail: 'ana@a.com',
          guestCount: 2,
          guestCountry: 'PT',
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      }),
    )
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      data: null,
      error: 'The selected option is not available for these dates',
    })
  })

  it('GET: answers 500 { data, error } and logs when the listing fails', async () => {
    const failure = new Error('db down')
    mockAuth.mockResolvedValue({ user: owner1 })
    ;(db.booking.findMany as jest.Mock).mockRejectedValueOnce(failure)
    const res = await list(req('/api/reservations'))
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Failed to fetch reservations.' })
    expect(logError).toHaveBeenCalledWith('reservations:GET', failure)
  })

  it('POST: answers 500 { data, error } and logs when the creation fails', async () => {
    const failure = new Error('db down')
    mockCreate.mockRejectedValue(failure)
    const res = await create(
      req('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          propertyId: 'p1',
          checkIn: '2026-06-01',
          checkOut: '2026-06-03',
          guestName: 'Ana A',
          guestEmail: 'ana@a.com',
          guestCount: 2,
          guestCountry: 'PT',
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      }),
    )
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'An unexpected error occurred.' })
    expect(logError).toHaveBeenCalledWith('reservations:POST', failure)
  })
})

describe('POST /api/reservations keeps the language chosen at booking (S8)', () => {
  const body = {
    propertyId: 'p1', checkIn: '2027-06-01', checkOut: '2027-06-03', guestName: 'Ana A', guestEmail: 'ana@a.com',
    guestCount: 2, guestCountry: 'PT', acceptedTerms: true, acceptedPrivacy: true,
  }
  beforeEach(() => {
    mockLimit.mockResolvedValue(true)
    mockOpen.mockResolvedValue(undefined)
    mockCreate.mockClear().mockResolvedValue({ id: 'new' })
  })

  it.each([
    ['rg-locale=es', 'es'],
    ['rg-locale=en', 'en'],
    ['rg-locale=fr', undefined],
    ['', undefined],
  ])('with cookie "%s" stores %s', async (cookie, expected) => {
    await create(req('/api/reservations', { method: 'POST', headers: { cookie }, body: JSON.stringify(body) }))
    expect(mockCreate.mock.calls[0][0].guestLocale).toBe(expected)
  })

  it('ignores a language sent in the body', async () => {
    await create(req('/api/reservations', { method: 'POST', body: JSON.stringify({ ...body, guestLocale: 'en' }) }))
    expect(mockCreate.mock.calls[0][0].guestLocale).toBeUndefined()
  })
})

describe('POST /api/reservations — fiscal block', () => {
  const body = {
    propertyId: 'p1',
    checkIn: '2027-03-01',
    checkOut: '2027-03-04',
    guestName: 'Ana',
    guestEmail: 'ana@example.com',
    guestCount: 2,
    guestCountry: 'PT',
    acceptedTerms: true,
    acceptedPrivacy: true,
  }
  const post = (payload: unknown) =>
    create(req('/api/reservations', { method: 'POST', body: JSON.stringify(payload) }))

  it('400 on a partial block or an invalid NIF, and no booking is created', async () => {
    for (const fiscal of [{ name: 'Ana Silva' }, { name: 'Ana Silva', taxNumber: '000000000', country: 'PT' }]) {
      const res = await post({ ...body, fiscal })
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.data).toBeNull()
      expect(json.details.fiscal).toBeDefined()
    }
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('hands the normalized block to the service without echoing it', async () => {
    mockCreate.mockResolvedValue({ id: 'b1' })
    const res = await post({ ...body, fiscal: { name: 'Ana Silva', taxNumber: 'pt 501 964 843', country: 'pt' } })
    expect(res.status).toBe(201)
    expect(mockCreate.mock.calls[0][0].fiscal).toEqual({ name: 'Ana Silva', taxNumber: '501964843', country: 'PT' })
    expect(await res.json()).toEqual({ data: { id: 'b1' }, error: null })
  })
})
