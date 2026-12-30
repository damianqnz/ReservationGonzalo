import { NextRequest } from 'next/server'
import { POST } from '../route'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { resendGuestEmail } from '@/domains/notification/services/guestMessageService'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { booking: { findUnique: jest.fn() } } }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({ resendGuestEmail: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const mockFind = (db as unknown as { booking: { findUnique: jest.Mock } }).booking.findUnique
const mockResend = resendGuestEmail as jest.Mock

const post = (body: unknown = { bookingId: 'b1', kind: 'BOOKING_CONFIRMATION' }) =>
  POST(
    new NextRequest('http://localhost/api/emails/resend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockFind.mockResolvedValue({ property: { ownerId: 'owner-1' } })
  mockResend.mockResolvedValue({ ok: true, sentAt: new Date('2027-06-09T14:00:00Z') })
})

describe('POST /api/emails/resend', () => {
  it('resends the asked email and says when', async () => {
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { sent: true, sentAt: '2027-06-09T14:00:00.000Z' }, error: null })
    expect(mockResend).toHaveBeenCalledWith('b1', 'BOOKING_CONFIRMATION')
  })

  it.each([
    [null, 401],
    [{ user: { id: 'guest', role: 'GUEST' } }, 403],
    [{ user: { id: 'other', role: 'OWNER' } }, 403],
  ])('sends nothing for session %o', async (session, status) => {
    mockAuth.mockResolvedValue(session)
    expect((await post()).status).toBe(status)
    expect(mockResend).not.toHaveBeenCalled()
  })

  it.each([{}, { bookingId: 'b1' }, { bookingId: 'b1', kind: 'ACCESS_DETAILS' }])('rejects %o', async (body) => {
    expect((await post(body)).status).toBe(400)
    expect(mockResend).not.toHaveBeenCalled()
  })

  it.each([
    ['NOT_FOUND', 404],
    ['CANCELLED', 409],
    ['NOT_APPLICABLE', 409],
    ['JUST_SENT', 409],
  ])('refuses %s with %i and its code', async (code, status) => {
    mockResend.mockResolvedValue({ ok: false, code })
    const res = await post()
    expect(res.status).toBe(status)
    expect(await res.json()).toMatchObject({ data: null, code })
  })

  it('answers 502 with the failure category when the email is rejected', async () => {
    mockResend.mockResolvedValue({ ok: false, code: 'SEND_FAILED', reason: 'SENDER_NOT_VERIFIED' })
    const res = await post()
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ code: 'SEND_FAILED', reason: 'SENDER_NOT_VERIFIED' })
  })
})
