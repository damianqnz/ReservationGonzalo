/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'
import { GET, maxDuration } from '../invoices/route'
import { processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'

jest.mock('@/domains/invoicing/services/invoiceWorker', () => ({ processInvoiceJobs: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockRun = processInvoiceJobs as jest.Mock
const call = (authorization = 'Bearer cron-secret') =>
  GET(new NextRequest('http://localhost/api/cron/invoices', { headers: { authorization } }))

beforeEach(() => {
  jest.resetAllMocks()
  process.env.CRON_SECRET = 'cron-secret'
  mockRun.mockResolvedValue({ issued: 0, retrying: 0, failed: 0 })
})

describe('GET /api/cron/invoices', () => {
  it.each(['Bearer nope', 'Bearer cron-secreT', 'Bearer cron-secret-longer', 'cron-secret', ''])(
    '401 for %p, doing no work',
    async (authorization) => {
      const res = await call(authorization)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ data: null, error: 'Unauthorized.' })
      expect(mockRun).not.toHaveBeenCalled()
    },
  )

  it('500 without a configured secret, doing no work', async () => {
    delete process.env.CRON_SECRET
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Server misconfiguration.' })
    expect(mockRun).not.toHaveBeenCalled()
  })

  it.each([
    [{ issued: 0, retrying: 0, failed: 0 }, 200],
    [{ issued: 2, retrying: 0, failed: 0 }, 200],
    [{ issued: 1, retrying: 1, failed: 0 }, 207],
    [{ issued: 1, retrying: 0, failed: 1 }, 207],
    [{ issued: 0, retrying: 1, failed: 1 }, 502],
  ])('answers counts only: %p → %i', async (counts, status) => {
    mockRun.mockResolvedValue(counts)
    const res = await call()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ data: counts, error: null })
  })

  it('500 when the run itself fails', async () => {
    mockRun.mockRejectedValue(new Error('db down'))
    const res = await call()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error.' })
  })

  it('allows the function 60 seconds', () => {
    expect(maxDuration).toBe(60)
  })
})
