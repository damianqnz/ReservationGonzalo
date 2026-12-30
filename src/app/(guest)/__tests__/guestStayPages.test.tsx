/** @jest-environment node */
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextRequest } from 'next/server'
import PortalCodePage, { metadata as portalMetadata } from '@/app/(guest)/portal/[code]/page'
import ConfirmacaoPage, { metadata as confirmationMetadata } from '@/app/(guest)/confirmacion/page'
import {
  findGuestBookingByConfirmationProof,
  findGuestBookingWithAccess,
  findGuestStayAccess,
} from '@/domains/booking/services/guestService'
import { bookerCookie, verifyGuestLinkToken } from '@/domains/booking/services/guestLink'
import { proxy, config } from '@/proxy'

jest.mock('@/domains/booking/services/guestService', () => ({
  findGuestBookingByConfirmationProof: jest.fn(),
  findGuestBookingWithAccess: jest.fn(),
  findGuestStayAccess: jest.fn(),
  findContactPhone: jest.fn(async () => '+351933333333'),
  guestAccessCookieName: () => 'guest',
}))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string, vars?: Record<string, unknown>) =>
    vars && 'when' in vars ? `${key}:${String(vars.when)}` : key),
  getLocale: jest.fn(async () => 'en'),
}))
const mockJar = new Map<string, string>()
jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: (name: string) => (mockJar.has(name) ? { value: mockJar.get(name) } : undefined),
  })),
}))
jest.mock('next/navigation', () => ({ redirect: jest.fn() }))
jest.mock('@/domains/booking/components/PendingPolling', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn(async () => null) }))

const DAY = 24 * 3600_000
const day = (offset: number) => new Date(Math.floor(Date.now() / DAY) * DAY + offset * DAY)
const makeBooking = (over: Record<string, unknown> = {}) => ({
  id: 'b1', confirmationCode: 'RG-AAAAAA', status: 'CONFIRMED', paymentStatus: 'PAID',
  checkIn: day(1), checkOut: day(5), nights: 4, guestCount: 2, pricePerNight: 100, cleaningFee: 0,
  securityDeposit: 0, totalPrice: 400, discountAmount: null, currency: 'EUR', room: null,
  property: {
    title: 'Casa', address: 'Rua 1', city: 'Lisboa', country: 'PT', checkInTime: '15:00',
    checkOutTime: '11:00', cancellationPolicy: 'FLEXIBLE', images: [],
  },
  ...over,
})
const ACCESS = {
  accessCode: '4321#', wifiName: 'CasaNet', wifiPassword: 'sol-e-mar', floor: '2',
  accessInstructions: 'Blue door', contactPhone: '+351900000000',
}

const text = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

async function portal(over: Record<string, unknown>, stay: unknown) {
  ;(findGuestBookingWithAccess as jest.Mock).mockResolvedValue(makeBooking(over))
  ;(findGuestStayAccess as jest.Mock).mockResolvedValue(stay)
  const page = (await PortalCodePage({ params: Promise.resolve({ code: 'RG-AAAAAA' }) })) as ReactElement
  return renderToStaticMarkup(await (page.type as (p: unknown) => Promise<ReactElement>)(page.props))
}

const released = (access: unknown = ACCESS) => ({
  release: { released: true, releaseAt: null, endsAt: day(5) }, access,
})
const held = (reason: string, releaseAt: Date | null = null) => ({
  release: { released: false, reason, releaseAt }, access: null,
})

describe('portal page: how to get in', () => {
  it('shows every access detail with copy buttons for the codes once released', async () => {
    const html = await portal({}, released())
    const out = text(html)
    for (const value of Object.values(ACCESS)) expect(out).toContain(value)
    expect(html.match(/data-copy="secret"/g)).toHaveLength(3)
    expect(html).toContain('href="tel:+351900000000"')
  })

  it('says to contact the host when released with nothing loaded', async () => {
    const empty = Object.fromEntries(Object.keys(ACCESS).map((k) => [k, null]))
    expect(text(await portal({}, released(empty)))).toContain('accessMissing')
  })

  it('says when the details will arrive, in Lisbon time', async () => {
    const out = text(await portal({}, held('SCHEDULED', new Date('2027-06-09T14:00:00Z'))))
    expect(out).toMatch(/accessScheduled:[^|]*9 June[^|]*15:00/)
    expect(out).not.toContain('4321#')
  })

  it('says the host will send them when automatic sending is off', async () => {
    expect(text(await portal({}, held('HOST_SENDS')))).toContain('accessHostSends')
  })

  it('says they come after payment for a confirmed but unpaid booking', async () => {
    expect(text(await portal({ paymentStatus: 'UNPAID' }, held('NOT_ELIGIBLE')))).toContain('accessAfterPayment')
  })

  it.each([
    ['pending', { status: 'PENDING', paymentStatus: 'UNPAID' }, 'statePending', true],
    ['cancelled', { status: 'CANCELLED' }, 'stateCancelled', false],
    ['refunded', { status: 'CANCELLED', paymentStatus: 'REFUNDED' }, 'stateRefunded', false],
    ['past', { checkIn: day(-9), checkOut: day(-5) }, 'statePast', false],
    ['no-show', { status: 'NO_SHOW' }, 'stateNoShow', false],
  ])('keeps a %s booking open, states it first and shows no codes', async (_l, over, key, mentionsAccess) => {
    const html = await portal(over, held('NOT_ELIGIBLE'))
    const out = text(html)
    expect(out.indexOf(`${key}Title`)).toBeGreaterThan(-1)
    expect(out.indexOf(`${key}Title`)).toBeLessThan(out.indexOf('stayDates'))
    expect(out.includes('|getIn|')).toBe(mentionsAccess)
    expect(html).not.toContain('data-copy="secret"')
    expect(out).toContain('RG-AAAAAA')
    expect(out).toContain('downloadPdf')
  })

  it('leads a confirmed booking with its state and never links to /login or /dashboard', async () => {
    const html = await portal({}, released())
    expect(text(html).indexOf('stateConfirmedTitle')).toBeLessThan(text(html).indexOf('stayDates'))
    expect(html).not.toContain('href="/dashboard')
    expect(html).not.toContain('href="/login')
  })
})

describe('confirmation page: view booking details (S1)', () => {
  beforeAll(() => {
    process.env.AUTH_SECRET ??= 'test-secret'
  })
  beforeEach(() => mockJar.clear())
  const asBooker = (id = 'b1') => mockJar.set('rg_booker_b1', bookerCookie(id).value)

  async function card(viaStripe: boolean) {
    ;(findGuestBookingByConfirmationProof as jest.Mock).mockImplementation(
      async (_id: string, _proof: unknown, onPaymentProven?: () => void) => {
        if (viaStripe) onPaymentProven?.()
        return makeBooking()
      },
    )
    const el = (await ConfirmacaoPage({ searchParams: Promise.resolve({ bookingId: 'b1' }) })) as ReactElement
    const html = renderToStaticMarkup(await (el.type as (p: unknown) => Promise<ReactElement>)(el.props))
    expect(html).not.toContain('href="/dashboard')
    return html
  }

  it('mints a personal link for a verified payment in the browser that booked', async () => {
    asBooker()
    const html = await card(true)
    const token = /href="\/api\/guest\/access\?token=([^"]+)"/.exec(html)![1]
    expect(verifyGuestLinkToken(makeBooking(), token)).toBe(true)
  })

  it.each([
    ['no cookie', () => {}],
    ['the cookie of another booking', () => asBooker('b2')],
  ])('confirms but offers the email and code form to a payment proof with %s', async (_name, arrange) => {
    arrange()
    const html = await card(true)
    expect(text(html)).toContain('confirmedTitle')
    expect(text(html)).toContain('findBooking')
    expect(html).toContain('href="/login?tab=guest"')
    expect(html).not.toContain('token=')
    expect(html).not.toContain('href="/portal')
  })

  it('goes to the portal without minting a link when only the cookie proved access', async () => {
    const html = await card(false)
    expect(html).toContain('href="/portal/RG-AAAAAA"')
    expect(html).not.toContain('token=')
  })
})

describe('portal page: the access section cannot be loaded', () => {
  async function broken(over: Record<string, unknown> = {}) {
    ;(findGuestBookingWithAccess as jest.Mock).mockResolvedValue(makeBooking(over))
    ;(findGuestStayAccess as jest.Mock).mockRejectedValueOnce(new Error('db down'))
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const page = (await PortalCodePage({ params: Promise.resolve({ code: 'RG-AAAAAA' }) })) as ReactElement
    return text(renderToStaticMarkup(await (page.type as (p: unknown) => Promise<ReactElement>)(page.props)))
  }

  it('says so, and still shows the booking', async () => {
    const out = await broken()
    expect(out).toContain('accessUnavailable')
    expect(out).toContain('stayDates')
  })

  it('says nothing for a booking with no way in to show', async () => {
    expect(await broken({ status: 'CANCELLED' })).not.toContain('accessUnavailable')
  })
})

describe('no referrer, no cache for pages that carry proofs or codes', () => {
  it.each(['/confirmacion?bookingId=b1', '/portal', '/portal/RG-AAAAAA'])('%s', async (path) => {
    const res = await proxy(new NextRequest(`http://localhost${path}`))
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow')
  })

  // next.config's global Referrer-Policy wins over the route's own header; only the proxy overrides it
  it('covers the signed-link route too, without touching other API routes', async () => {
    expect(config.matcher).toContain('/api/guest/access')
    const res = await proxy(new NextRequest('http://localhost/api/guest/access?token=x'))
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('leaves other pages as they were', async () => {
    const res = await proxy(new NextRequest('http://localhost/checkout?bookingId=b1'))
    expect(res.headers.get('referrer-policy')).toBeNull()
    expect(res.headers.get('cache-control')).toBeNull()
  })

  it('also sets the document policy, which covers client-side navigation', () => {
    expect(portalMetadata.referrer).toBe('no-referrer')
    expect(confirmationMetadata.referrer).toBe('no-referrer')
  })
})

describe('portal page: how to reach the host (S12)', () => {
  afterEach(() => delete process.env.NEXT_PUBLIC_CONTACT_EMAIL)

  it('uses the configured address', async () => {
    process.env.NEXT_PUBLIC_CONTACT_EMAIL = 'hola@casa.test'
    const html = await portal({}, held('HOST_SENDS'))
    expect(html).toContain('href="mailto:hola@casa.test?subject=RG-AAAAAA"')
  })

  it('offers the property phone, and never a dead address, without one', async () => {
    const html = await portal({}, held('HOST_SENDS'))
    expect(html).toContain('href="tel:+351933333333"')
    expect(html).toContain('contactPhoneDesc')
    expect(html).not.toContain('mailto:')
  })
})
