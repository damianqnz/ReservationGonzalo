/** @jest-environment node */
import { NextRequest } from 'next/server'
import { GET } from '../route'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'
import { verifyGuestLinkToken } from '@/domains/booking/services/guestLink'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { booking: { findUnique: jest.fn() } } }))
// next-intl ships ESM only: interpolate the real messages
jest.mock('next-intl', () => ({
  createTranslator:
    ({ messages }: { messages: { Emails: Record<string, Record<string, string>> } }) =>
    (key: string, values: Record<string, string>) => {
      const [group, name] = key.split('.')
      return messages.Emails[group][name].replace(/\{(\w+)\}/g, (_match, value: string) => values[value])
    },
}))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }))

const mockAuth = auth as unknown as jest.Mock
const mockFind = (db as unknown as { booking: { findUnique: jest.Mock } }).booking.findUnique
const DAY = 24 * 3600_000
const booking = {
  id: 'b1',
  confirmationCode: 'RG-AAAAAA',
  status: 'CONFIRMED',
  paymentStatus: 'UNPAID',
  guestName: 'Ana',
  guestPhone: '+351 911 111 111',
  guestLocale: 'es',
  checkOut: new Date(Date.now() + 5 * DAY),
  property: { ownerId: 'owner-1', title: 'Casa', checkOutTime: '11:00' },
}

const get = (query = '?bookingId=b1') => GET(new NextRequest(`http://localhost/api/emails/whatsapp${query}`))

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  process.env.AUTH_SECRET = 'test-secret'
  process.env.NEXT_PUBLIC_APP_URL = 'https://rg.test'
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockFind.mockResolvedValue(booking)
})

describe('GET /api/emails/whatsapp', () => {
  it('opens WhatsApp with the signed booking link, in the guest language, leaking no referrer', async () => {
    const res = await get()
    expect(res.status).toBe(303)
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
    const url = new URL(res.headers.get('location')!)
    expect(url.origin + url.pathname).toBe('https://wa.me/351911111111')
    const text = url.searchParams.get('text')!
    expect(text).toContain('Hola Ana')
    const token = text.match(/https:\/\/rg\.test\/api\/guest\/access\?token=(\S+)/)![1]
    expect(verifyGuestLinkToken(booking, token)).toBe(true)
  })

  it.each([
    ['no session', null, booking, 401],
    ['another host', { user: { id: 'other', role: 'OWNER' } }, booking, 403],
    ['unknown booking', undefined, null, 404],
    ['cancelled booking', undefined, { ...booking, status: 'CANCELLED' }, 409],
    ['pending booking', undefined, { ...booking, status: 'PENDING' }, 409],
    ['refunded booking', undefined, { ...booking, paymentStatus: 'REFUNDED' }, 409],
    ['expired link', undefined, { ...booking, checkOut: new Date(Date.now() - 6 * DAY) }, 409],
    ['no phone', undefined, { ...booking, guestPhone: null }, 409],
  ])('gives no link for %s', async (_name, session, found, status) => {
    if (session !== undefined) mockAuth.mockResolvedValue(session)
    mockFind.mockResolvedValue(found)
    const res = await get()
    expect(res.status).toBe(status)
    expect(res.headers.get('location')).toBeNull()
    expect(await res.text()).not.toContain('token')
  })

  it('400 without a booking', async () => {
    expect((await get('')).status).toBe(400)
  })
})
