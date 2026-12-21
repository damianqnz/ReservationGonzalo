import type { ReactElement } from 'react'
import PortalCodePage from '@/app/(guest)/portal/[code]/page'
import ConfirmacaoPage from '@/app/(guest)/confirmacion/page'
import { createGuestAccessToken, guestAccessCookieName } from '@/domains/booking/services/guestService'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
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
})

beforeEach(() => {
  seedTwoOwners()
  tables.booking[0] = { ...tables.booking[0], paymentIntentId: 'pi_123' }
  cookieJar = {}
  jest.clearAllMocks()
})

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
    const el = await render({ bookingId: 'b1', payment_intent: 'pi_other' })
    for (const secret of PII) expect(serialized(el)).not.toContain(secret)
  })

  it('shows the booking when payment_intent matches the booking', async () => {
    const el = await render({ bookingId: 'b1', payment_intent: 'pi_123' })
    expect(serialized(el)).toContain('RG-AAAAAA')
  })

  it('shows the booking when payment_intent_client_secret matches the booking', async () => {
    const el = await render({ bookingId: 'b1', payment_intent_client_secret: 'pi_123_secret_zzz' })
    expect(serialized(el)).toContain('RG-AAAAAA')
  })

  it('keeps showing the cancelled card and redirecting without a bookingId (preserved)', async () => {
    const cancelled = await render({ error: 'cancelled' })
    expect(cancelled).toBeTruthy()
    await expect(render({})).rejects.toThrow('NEXT_REDIRECT:/')
  })
})
