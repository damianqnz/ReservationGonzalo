import { NextRequest } from 'next/server'
import { POST } from '../route'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'

// Real emailService; only the outside world (Resend, i18n files, cookies) is faked.
const send = jest.fn()
jest.mock('resend', () => ({ Resend: jest.fn().mockImplementation(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next-intl', () => ({
  createTranslator: ({ locale }: { locale: string }) =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) => `${locale}:${key}${values ? JSON.stringify(values) : ''}`,
      { rich: (key: string) => key },
    ),
}))
jest.mock('next/headers', () => ({
  cookies: jest.fn().mockResolvedValue({ get: (name: string) => (name === 'rg-locale' ? { value: 'en' } : undefined) }),
}))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { booking: { findUnique: jest.fn() } } }))

const mockAuth = auth as unknown as jest.Mock
const mockFind = (db as unknown as { booking: { findUnique: jest.Mock } }).booking.findUnique
const fetchSpy = jest.fn()

const booking = {
  id: 'b1',
  guestName: 'Ana',
  guestEmail: 'ana@example.com',
  checkIn: new Date('2026-05-10T00:00:00.000Z'),
  checkOut: new Date('2026-05-12T00:00:00.000Z'),
  property: {
    id: 'p1',
    title: 'Casa Alfama',
    ownerId: 'owner-1',
    accessCode: '1234',
    wifiName: 'Casa',
    wifiPassword: 'secret',
    floor: '2',
    accessInstructions: 'Ring twice',
    contactPhone: '+351900000000',
  },
  room: { name: 'Room A' },
}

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
  ;(jest.requireMock('resend').Resend as jest.Mock).mockImplementation(() => ({ emails: { send } }))
  ;(jest.requireMock('next/headers').cookies as jest.Mock).mockResolvedValue({
    get: (name: string) => (name === 'rg-locale' ? { value: 'en' } : undefined),
  })
  jest.spyOn(console, 'error').mockImplementation(() => {})
  global.fetch = fetchSpy
  process.env.RESEND_API_KEY = 're_test'
  process.env.RESEND_FROM_EMAIL = 'from@x.pt'
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockFind.mockResolvedValue(booking)
  send.mockResolvedValue({ error: null })
})

describe('POST /api/emails/checkin — sends through emailService (S28)', () => {
  it('sends one react-email message from RESEND_FROM_EMAIL to the guest, with the per-send locale subject', async () => {
    const res = await post()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { sent: true }, error: null })
    expect(send).toHaveBeenCalledTimes(1)
    const message = send.mock.calls[0][0]
    expect(message.from).toBe('from@x.pt')
    expect(message.to).toBe('ana@example.com')
    expect(message.subject).toBe('en:checkin.subject{"property":"Casa Alfama"}')
    expect(message.react).toBeDefined()
    expect(message).not.toHaveProperty('html')
  })

  it('no longer talks to the Resend HTTP API by hand', async () => {
    await post()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('does not fall back to a hardcoded sender: refuses with 503 when RESEND_FROM_EMAIL is missing', async () => {
    delete process.env.RESEND_FROM_EMAIL

    const res = await post()

    expect(res.status).toBe(503)
    expect((await res.json()).data).toBeNull()
    expect(send).not.toHaveBeenCalled()
  })

  it('answers 502 and logs the failure when Resend rejects the message', async () => {
    send.mockResolvedValue({ error: { message: 'domain not verified' } })

    const res = await post()

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ data: null, error: 'Failed to send email.' })
    expect(console.error).toHaveBeenCalled()
  })
})

describe('POST /api/emails/checkin — authorisation and validation (preserved)', () => {
  it('401 without a session', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await post()
    expect(res.status).toBe(401)
    expect(send).not.toHaveBeenCalled()
  })

  it('403 for a non OWNER/ADMIN role', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'g1', role: 'GUEST' } })
    const res = await post()
    expect(res.status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })

  it("403 when an OWNER asks for a booking of someone else's property", async () => {
    mockAuth.mockResolvedValue({ user: { id: 'other-owner', role: 'OWNER' } })
    const res = await post()
    expect(res.status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })

  it('lets an ADMIN send for any property', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } })
    expect((await post()).status).toBe(200)
  })

  it('404 when the booking does not exist and 400 on an invalid body', async () => {
    mockFind.mockResolvedValue(null)
    expect((await post()).status).toBe(404)
    expect((await post({})).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })
})
