import { NextRequest } from 'next/server'
import { POST } from '../route'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { sendAccessManually } from '@/domains/notification/services/guestMessageService'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { booking: { findUnique: jest.fn() } } }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessManually: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const mockFind = (db as unknown as { booking: { findUnique: jest.Mock } }).booking.findUnique
const mockSend = sendAccessManually as jest.Mock

function post(body: unknown = { bookingId: 'b1' }) {
  return POST(
    new NextRequest('http://localhost/api/emails/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.pt'
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockFind.mockResolvedValue({ property: { ownerId: 'owner-1' } })
  mockSend.mockResolvedValue({ ok: true, sentAt: new Date('2027-06-09T14:00:00Z') })
})

describe('POST /api/emails/checkin — manual send', () => {
  it('sends through the message service and says when', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { sent: true, sentAt: '2027-06-09T14:00:00.000Z' }, error: null })
    expect(mockSend).toHaveBeenCalledWith('b1', { confirmUnpaid: false })
  })

  it('passes the explicit confirmation for an unpaid booking', async () => {
    await post({ bookingId: 'b1', confirmUnpaid: true })
    expect(mockSend).toHaveBeenCalledWith('b1', { confirmUnpaid: true })
  })

  it.each([
    ['NOT_FOUND', 404],
    ['CANCELLED', 409],
    ['REFUNDED', 409],
    ['PAST', 409],
    ['PENDING', 409],
    ['MISSING_DATA', 409],
    ['UNPAID_CONFIRM_REQUIRED', 409],
    ['IN_PROGRESS', 409],
    ['JUST_SENT', 409],
  ])('refuses %s with %i and its code', async (code, status) => {
    mockSend.mockResolvedValue({ ok: false, code })
    const res = await post()
    expect(res.status).toBe(status)
    expect(await res.json()).toMatchObject({ data: null, code })
  })

  it('answers 502 with the failure category when the email is rejected', async () => {
    mockSend.mockResolvedValue({ ok: false, code: 'SEND_FAILED', reason: 'SENDER_NOT_VERIFIED' })
    const res = await post()
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({
      data: null,
      error: 'Failed to send email.',
      code: 'SEND_FAILED',
      reason: 'SENDER_NOT_VERIFIED',
    })
  })

  it('refuses with 503 when email is not configured', async () => {
    delete process.env.RESEND_FROM_EMAIL
    const res = await post()
    expect(res.status).toBe(503)
    expect(mockSend).not.toHaveBeenCalled()
  })
})

describe('POST /api/emails/checkin — authorisation and validation (preserved)', () => {
  it('401 without a session', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await post()).status).toBe(401)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('403 for a non OWNER/ADMIN role', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'g1', role: 'GUEST' } })
    expect((await post()).status).toBe(403)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it("403 when an OWNER asks for a booking of someone else's property", async () => {
    mockAuth.mockResolvedValue({ user: { id: 'other-owner', role: 'OWNER' } })
    expect((await post()).status).toBe(403)
    expect(mockSend).not.toHaveBeenCalled()
  })

  it('lets an ADMIN send for any property', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } })
    expect((await post()).status).toBe(200)
  })

  it('404 when the booking does not exist and 400 on an invalid body', async () => {
    mockFind.mockResolvedValue(null)
    expect((await post()).status).toBe(404)
    expect((await post({})).status).toBe(400)
    expect(mockSend).not.toHaveBeenCalled()
  })
})
