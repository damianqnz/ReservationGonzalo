/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server'
import { GET, maxDuration } from '../invoices/route'
import { nameIssuedSeries, processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'

jest.mock('@/domains/invoicing/services/invoiceWorker', () => ({
  processInvoiceJobs: jest.fn(),
  nameIssuedSeries: jest.fn(),
}))
jest.mock('@/domains/invoicing/services/invoiceDeliveryService', () => ({ processInvoiceDeliveries: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockRun = processInvoiceJobs as jest.Mock
const mockDeliver = processInvoiceDeliveries as jest.Mock
const noEmails = { sent: 0, waiting: 0, retrying: 0, failed: 0 }
const call = (authorization = 'Bearer cron-secret') =>
  GET(new NextRequest('http://localhost/api/cron/invoices', { headers: { authorization } }))

beforeEach(() => {
  jest.resetAllMocks()
  process.env.CRON_SECRET = 'cron-secret'
  mockRun.mockResolvedValue({ issued: 0, retrying: 0, failed: 0 })
  mockDeliver.mockResolvedValue(noEmails)
})

describe('GET /api/cron/invoices', () => {
  it.each(['Bearer nope', 'Bearer cron-secreT', 'Bearer cron-secret-longer', 'cron-secret', ''])(
    '401 for %p, doing no work',
    async (authorization) => {
      const res = await call(authorization)
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ data: null, error: 'Unauthorized.' })
      expect(mockRun).not.toHaveBeenCalled()
      expect(mockDeliver).not.toHaveBeenCalled()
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
    expect(await res.json()).toEqual({ data: { ...counts, emails: noEmails }, error: null })
  })

  const ok = { issued: 1, retrying: 0, failed: 0 }
  const bad = { issued: 0, retrying: 1, failed: 0 }
  const idle = { issued: 0, retrying: 0, failed: 0 }
  it.each([
    ['every email sent', ok, { sent: 2 }, 200],
    ['a PDF still being generated', ok, { waiting: 1 }, 200],
    ['some emails not sent', ok, { sent: 1, failed: 1 }, 207],
    ['no email sent though invoices were issued', ok, { retrying: 1 }, 502],
    ['nothing issued though an email was sent', bad, { sent: 1 }, 502],
    ['only email failures', idle, { failed: 1 }, 502],
  ])('neither side hides the other: %s', async (_label, counts, emails, status) => {
    mockRun.mockResolvedValue(counts)
    mockDeliver.mockResolvedValue({ ...noEmails, ...emails })
    const res = await call()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ data: { ...counts, emails: { ...noEmails, ...emails } }, error: null })
  })

  it('delivers after issuing, keeping part of the budget for the emails', async () => {
    const before = Date.now()
    await call()
    const [[issuing]] = mockRun.mock.calls
    const [[delivering]] = mockDeliver.mock.calls
    expect(delivering.deadline - issuing.deadline).toBe(55_000)
    expect(delivering.deadline).toBeGreaterThanOrEqual(before + 170_000)
    expect(delivering.deadline).toBeLessThanOrEqual(Date.now() + 170_000)
    expect(mockRun.mock.invocationCallOrder[0]).toBeLessThan(mockDeliver.mock.invocationCallOrder[0])
  })

  it.each([
    ['issuing', () => mockRun, () => mockDeliver],
    ['delivery', () => mockDeliver, () => mockRun],
  ])('500 when the %s run itself fails, still running the other', async (_label, broken, other) => {
    broken().mockRejectedValue(new Error('db down'))
    const res = await call()
    expect(other()).toHaveBeenCalled()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal server error.' })
  })

  it('looks up series names last, so a slow one takes nothing from issuing or the emails', async () => {
    await call()
    const naming = nameIssuedSeries as jest.Mock
    expect(naming).toHaveBeenCalledTimes(1)
    expect(naming.mock.calls[0][0].deadline).toBe(mockDeliver.mock.calls[0][0].deadline)
    expect(naming.mock.invocationCallOrder[0]).toBeGreaterThan(mockDeliver.mock.invocationCallOrder[0])
  })

  it.each([
    [{ deferred: 2 }, {}],
    [{}, { deferred: 1 }],
  ])('207 when work was left for the next run: %p %p', async (issuing, delivering) => {
    mockRun.mockResolvedValue({ issued: 0, retrying: 0, failed: 0, ...issuing })
    mockDeliver.mockResolvedValue({ ...noEmails, ...delivering })
    const res = await call()
    expect(res.status).toBe(207)
    expect(await res.json()).toEqual({
      data: { issued: 0, retrying: 0, failed: 0, ...issuing, emails: { ...noEmails, ...delivering } },
      error: null,
    })
  })

  it('allows the function 180 seconds', () => {
    expect(maxDuration).toBe(180)
  })
})
