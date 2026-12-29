import { NextRequest } from 'next/server'
import { GET, maxDuration } from '../route'
import { releaseAbandonedHolds } from '@/domains/payment/services/paymentService'

jest.mock('@/domains/payment/services/paymentService', () => ({ releaseAbandonedHolds: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockSweep = releaseAbandonedHolds as jest.Mock
const call = (secret = 'cron-secret') =>
  GET(new NextRequest('http://localhost/api/cron/holds', { headers: { authorization: `Bearer ${secret}` } }))

beforeEach(() => {
  jest.resetAllMocks()
  process.env.CRON_SECRET = 'cron-secret'
})

describe('GET /api/cron/holds (S6)', () => {
  it('401 with a wrong secret, doing no work', async () => {
    const res = await call('nope')
    expect(res.status).toBe(401)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it('500 without a configured secret, doing no work', async () => {
    delete process.env.CRON_SECRET
    expect((await call()).status).toBe(500)
    expect(mockSweep).not.toHaveBeenCalled()
  })

  it.each([
    [0, 200],
    [1, 207],
  ])('answers counts only (failed=%i → %i)', async (failed, status) => {
    mockSweep.mockResolvedValue({ released: 2, kept: 1, failed })
    const res = await call()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ data: { released: 2, kept: 1, failed }, error: null })
  })

  it('502 when every hold processed in the run failed', async () => {
    mockSweep.mockResolvedValue({ released: 0, kept: 0, failed: 2 })
    expect((await call()).status).toBe(502)
  })

  it('207, not 502, when the only problem is holds Stripe does not know', async () => {
    mockSweep.mockResolvedValue({ released: 0, kept: 0, failed: 0, missing: 2 })
    expect((await call()).status).toBe(207)
  })

  it('allows the function 60 seconds', () => {
    expect(maxDuration).toBe(60)
  })

  it('500 when the sweep itself fails', async () => {
    mockSweep.mockRejectedValue(new Error('db down'))
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error.' })
  })
})
