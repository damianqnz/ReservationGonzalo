import { NextRequest } from 'next/server'
import { GET } from '../route'
import { sendDueAccessDetails } from '@/domains/notification/services/guestMessageService'

jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendDueAccessDetails: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
const mockSend = sendDueAccessDetails as jest.Mock

const call = (secret: string | null = 'cron-secret') =>
  GET(
    new NextRequest('http://localhost/api/cron/access', {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    }),
  )

beforeEach(() => {
  jest.resetAllMocks()
  process.env.CRON_SECRET = 'cron-secret'
  mockSend.mockResolvedValue({ sent: 0, failed: 0, missing: 0 })
})

describe('GET /api/cron/access', () => {
  it.each([null, 'nope'])('401 with secret %s, sending nothing', async (secret) => {
    expect((await call(secret)).status).toBe(401)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('500 without a configured secret', async () => {
    delete process.env.CRON_SECRET
    expect((await call()).status).toBe(500)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it.each([
    [{ sent: 0, failed: 0, missing: 0 }, 200],
    [{ sent: 2, failed: 0, missing: 0 }, 200],
    [{ sent: 2, failed: 1, missing: 0 }, 207],
    [{ sent: 0, failed: 0, missing: 1 }, 207],
    [{ sent: 0, failed: 2, missing: 0 }, 502],
  ])('answers counts only: %o → %i', async (counts, status) => {
    mockSend.mockResolvedValue(counts)
    const res = await call()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ data: counts, error: null })
    expect(mockSend).toHaveBeenCalledWith({ deadline: expect.any(Number) })
  })

  it('500 when the run fails', async () => {
    mockSend.mockRejectedValue(new Error('db down'))
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error.' })
  })
})
