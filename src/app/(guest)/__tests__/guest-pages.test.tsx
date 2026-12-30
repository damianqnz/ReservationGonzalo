import type { ReactElement } from 'react'
import PortalCodePage from '@/app/(guest)/portal/[code]/page'
import ConfirmacaoPage from '@/app/(guest)/confirmacion/page'
import { createGuestAccessToken, guestAccessCookieName } from '@/domains/booking/services/guestService'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
// Stripe holds <paymentIntentId>_secret_zzz for every PaymentIntent
const mockRetrieve = jest.fn()
jest.mock('stripe', () => jest.fn(() => ({ paymentIntents: { retrieve: (...args: unknown[]) => mockRetrieve(...args) } })))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
  getLocale: jest.fn(async () => 'en'),
}))
jest.mock('@/domains/booking/components/PendingPolling', () => ({ __esModule: true, default: () => null }))
jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  }),
}))

let cookieJar: Record<string, string> = {}
jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: (name: string) => (name in cookieJar ? { name, value: cookieJar[name] } : undefined),
  })),
}))

const PII = ['Ana A', 'ana@a.com', 'RG-AAAAAA']

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret-for-guest-access'
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
})

beforeEach(() => {
  seedTwoOwners()
  tables.booking[0] = { ...tables.booking[0], paymentIntentId: 'pi_123', checkOut: new Date('2026-05-05T00:00:00Z') }
  cookieJar = {}
  jest.clearAllMocks()
  mockRetrieve.mockImplementation(async (id: string) => ({ id, client_secret: `${id}_secret_zzz` }))
})

const typeName = (el: unknown): string => (el as { type: { name: string } }).type.name

function serialized(el: unknown): string {
  return JSON.stringify(el)
}

describe('portal/[code] page', () => {
  const render = (code: string) => PortalCodePage({ params: Promise.resolve({ code }) }) as Promise<ReactElement>

  it('renders no guest data for a bare code and does not query the booking', async () => {
    const el = await render('RG-AAAAAA')
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
    expect(db.booking.findUnique).not.toHaveBeenCalled()
  })

  it('renders no guest data when the cookie was issued for another code', async () => {
    cookieJar[guestAccessCookieName('RG-AAAAAA')] = createGuestAccessToken('RG-BBBBBB')
    const el = await render('RG-AAAAAA')
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
  })

  it('renders the booking when the access cookie proves the lookup', async () => {
    cookieJar[guestAccessCookieName('RG-AAAAAA')] = createGuestAccessToken('RG-AAAAAA')
    const el = await render('RG-AAAAAA')
    expect(serialized(el)).toContain('RG-AAAAAA')
  })

  it('fails closed to the NotFound card, with no guest data, when the signing secret is missing (L12 R4-2)', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    cookieJar[guestAccessCookieName('RG-AAAAAA')] = token
    const saved = { auth: process.env.AUTH_SECRET, next: process.env.NEXTAUTH_SECRET }
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
    try {
      const el = await render('RG-AAAAAA')
      expect(typeName(el)).toBe('NotFound')
      for (const secret of PII) expect(serialized(el)).not.toContain(secret)
      expect(logError).toHaveBeenCalledWith('guest/portal:access', expect.any(Error))
    } finally {
      process.env.AUTH_SECRET = saved.auth
      if (saved.next !== undefined) process.env.NEXTAUTH_SECRET = saved.next
    }
  })
})

describe('confirmacion page', () => {
  const render = (sp: Record<string, string>) =>
    ConfirmacaoPage({ searchParams: Promise.resolve(sp) }) as Promise<ReactElement>

  it('shows a generic confirmation without guest data when only a bookingId is given', async () => {
    const el = await render({ bookingId: 'b1' })
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
    expect(db.booking.findFirst).not.toHaveBeenCalled()
    expect(db.booking.findUnique).not.toHaveBeenCalled()
  })

  it('shows a generic confirmation when the payment_intent belongs to another booking', async () => {
    const el = await render({
      bookingId: 'b1',
      payment_intent: 'pi_other',
      payment_intent_client_secret: 'pi_other_secret_zzz',
    })
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
  })

  it('treats a bare payment_intent id as no proof: generic card, Stripe never asked (L12 R1-003)', async () => {
    const el = await render({ bookingId: 'b1', payment_intent: 'pi_123' })
    expect(typeName(el)).toBe('GenericConfirmationCard')
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
    expect(mockRetrieve).not.toHaveBeenCalled()
  })

  it('shows the booking when payment_intent_client_secret is the one Stripe holds for the booking', async () => {
    const el = await render({ bookingId: 'b1', payment_intent: 'pi_123', payment_intent_client_secret: 'pi_123_secret_zzz' })
    expect(serialized(el)).toContain('RG-AAAAAA')
    expect(mockRetrieve).toHaveBeenCalledWith('pi_123')
  })

  it('shows the generic card for a made-up client secret suffix', async () => {
    const el = await render({ bookingId: 'b1', payment_intent_client_secret: 'pi_123_secret_made-up' })
    expect(typeName(el)).toBe('GenericConfirmationCard')
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
  })

  it('shows the booking behind a signed access cookie when nothing was paid (preserved precedence)', async () => {
    cookieJar[guestAccessCookieName('RG-AAAAAA')] = createGuestAccessToken('RG-AAAAAA')
    const el = await render({ bookingId: 'b1', code: 'RG-AAAAAA' })
    expect(serialized(el)).toContain('RG-AAAAAA')
    expect(mockRetrieve).not.toHaveBeenCalled()
  })

  it('fails closed to the generic card, with no guest data, when the signing secret is missing (L12 R4-2)', async () => {
    cookieJar[guestAccessCookieName('RG-AAAAAA')] = createGuestAccessToken('RG-AAAAAA')
    const saved = { auth: process.env.AUTH_SECRET, next: process.env.NEXTAUTH_SECRET }
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
    try {
      const el = await render({ bookingId: 'b1', code: 'RG-AAAAAA' })
      expect(typeName(el)).toBe('GenericConfirmationCard')
      for (const secret of PII) expect(serialized(el)).not.toContain(secret)
      expect(logError).toHaveBeenCalledWith('guest/confirmacion:proof', expect.any(Error))
    } finally {
      process.env.AUTH_SECRET = saved.auth
      if (saved.next !== undefined) process.env.NEXTAUTH_SECRET = saved.next
    }
  })

  it('keeps showing the cancelled card and redirecting without a bookingId (preserved)', async () => {
    const cancelled = await render({ error: 'cancelled' })
    expect(cancelled).toBeTruthy()
    await expect(render({})).rejects.toThrow('NEXT_REDIRECT:/')
  })
})
