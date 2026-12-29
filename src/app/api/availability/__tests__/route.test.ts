import { NextRequest } from 'next/server'
import { GET } from '../route'
import { db } from '@/shared/lib/db'
import { checkRoomAvailability, getUnavailableDates } from '@/domains/booking/services/availabilityService'
import { checkRateLimit } from '@/shared/lib/rateLimiter'

jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { searchEvent: { create: jest.fn() } } }))
jest.mock('@/domains/booking/services/availabilityService', () => ({
  checkAvailability: jest.fn(),
  checkRoomAvailability: jest.fn(),
  getUnavailableDates: jest.fn(),
  getUnavailableDatesForRoom: jest.fn(),
}))

const mockCreate = (db as unknown as { searchEvent: { create: jest.Mock } }).searchEvent.create
const mockCheck = checkRoomAvailability as jest.Mock
const mockLimit = checkRateLimit as jest.Mock

const PROPERTY_ID = 'clh3am9z40000abcdefghijkl'
const ROOM_ID = 'clh3am9z40001abcdefghijkl'
const url =
  `http://localhost/api/availability?propertyId=${PROPERTY_ID}&roomId=${ROOM_ID}` +
  '&startDate=2030-05-10&endDate=2030-05-12'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockCheck.mockResolvedValue(true)
  mockLimit.mockResolvedValue(true)
})

describe('GET /api/availability range check — SearchEvent write (S30)', () => {
  it('waits for the SearchEvent write before answering', async () => {
    let written = false
    mockCreate.mockImplementation(async () => {
      await tick()
      written = true
    })

    const res = await GET(new NextRequest(url))

    expect(written).toBe(true)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { available: true }, error: null })
    expect(mockCreate).toHaveBeenCalledTimes(1)
    expect(mockCreate.mock.calls[0][0].data).toMatchObject({ propertyId: PROPERTY_ID, roomId: ROOM_ID })
  })

  it('still answers the availability when the write fails, and logs the failure with its scope', async () => {
    mockCreate.mockRejectedValue(new Error('db down'))

    const res = await GET(new NextRequest(url))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { available: true }, error: null })
    const lines = (console.error as jest.Mock).mock.calls.map(([line]) => JSON.parse(line as string))
    expect(lines).toEqual([
      expect.objectContaining({ level: 'error', scope: 'availability/GET searchEvent', message: 'db down' }),
    ])
  })

  it('keeps the session cookie (preserved)', async () => {
    mockCreate.mockResolvedValue({})
    const res = await GET(new NextRequest(url))
    expect(res.cookies.get('rg-session-id')?.value).toBeTruthy()
  })

  it('rejects an invalid range with 400 and writes nothing (preserved)', async () => {
    const res = await GET(new NextRequest(url.replace('endDate=2030-05-12', 'endDate=2030-05-09')))
    expect(res.status).toBe(400)
    expect(mockCreate).not.toHaveBeenCalled()
  })
})

describe('GET /api/availability — SearchEvent write limit (S25)', () => {
  const from = (headers: Record<string, string>) => new NextRequest(url, { headers })

  it('limits writes per trusted client IP (last x-forwarded-for hop, never the client-supplied first one)', async () => {
    mockCreate.mockResolvedValue({})

    await GET(from({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }))

    expect(mockLimit).toHaveBeenCalledTimes(1)
    const [key, limit, windowMs] = mockLimit.mock.calls[0]
    expect(key).toBe('availability:203.0.113.9')
    expect(limit).toBeGreaterThan(0)
    expect(windowMs).toBeGreaterThan(0)
    expect(mockCreate.mock.calls[0][0].data.ipAddress).toBe('203.0.113.9')
  })

  it('over the limit it writes no SearchEvent but still answers the availability', async () => {
    mockLimit.mockResolvedValue(false)

    const res = await GET(from({ 'x-forwarded-for': '203.0.113.9' }))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { available: true }, error: null })
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('does not rate-limit the dates-only listing, which writes nothing (preserved)', async () => {
    ;(getUnavailableDates as jest.Mock).mockResolvedValue([])
    const res = await GET(new NextRequest(`http://localhost/api/availability?propertyId=${PROPERTY_ID}`))
    expect(res.status).toBe(200)
    expect(mockLimit).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })
})

describe('GET /api/availability range validation (S29)', () => {
  it('answers a string error with the field under details when endDate is not after startDate', async () => {
    const res = await GET(new NextRequest(url.replace('endDate=2030-05-12', 'endDate=2030-05-10')))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      data: null,
      error: 'endDate must be after startDate',
      details: { endDate: ['endDate must be after startDate'] },
    })
    expect(mockCheck).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })
})

describe('GET /api/availability uses the shared offerability rule (T1 S1)', () => {
  it('forwards guests to the service so capacity is enforced by the single rule', async () => {
    mockCreate.mockResolvedValue({})
    const res = await GET(new NextRequest(`${url}&guests=3`))

    expect(res.status).toBe(200)
    expect(mockCheck).toHaveBeenCalledWith(
      ROOM_ID,
      new Date('2030-05-10T00:00:00.000Z'),
      new Date('2030-05-12T00:00:00.000Z'),
      3,
    )
  })

  it('rejects a non-positive guest count with 400 and writes nothing', async () => {
    const res = await GET(new NextRequest(`${url}&guests=0`))
    expect(res.status).toBe(400)
    expect(mockCheck).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })
})
