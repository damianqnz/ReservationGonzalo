import { renderToStaticMarkup } from 'react-dom/server'
import ReviewPage, { generateMetadata } from '../review/[bookingId]/page'
import { createReviewInviteToken } from '@/domains/review/services/guestReviewService'
import { reviewTokenCookieName } from '@/domains/review/lib/reviewTokenCookie'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import pt from '../../../../messages/pt.json'
import en from '../../../../messages/en.json'
import es from '../../../../messages/es.json'

jest.mock('@/shared/lib/db', () => ({
  db: { booking: { findUnique: jest.fn() } },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/components/layout/Navbar', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/layout/Footer', () => ({ __esModule: true, default: () => null }))
let cookieJar: Record<string, string> = {}
jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: (name: string) => (name in cookieJar ? { name, value: cookieJar[name] } : undefined),
  })),
}))

const CATALOGS = { pt, en, es } as const
type Locale = keyof typeof CATALOGS
let locale: Locale = 'pt'

function lookup(ns: string, key: string, vars?: Record<string, unknown>): unknown {
  const path = `${ns}.${key}`.split('.')
  const value = path.reduce<unknown>(
    (node, part) => (node && typeof node === 'object' && part in node ? (node as Record<string, unknown>)[part] : undefined),
    CATALOGS[locale],
  )
  if (typeof value !== 'string') return value
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars && name in vars ? String(vars[name]) : match,
  )
}

function makeT(ns: string) {
  const t = (key: string, vars?: Record<string, unknown>) => {
    const value = lookup(ns, key, vars)
    return typeof value === 'string' ? value : `${ns}.${key}`
  }
  return Object.assign(t, { raw: (key: string) => lookup(ns, key) })
}

jest.mock('next-intl/server', () => ({
  getLocale: async () => locale,
  getTranslations: async (ns: string) => makeT(ns),
}))
jest.mock('next-intl', () => ({
  useLocale: () => locale,
  useTranslations: (ns: string) => makeT(ns),
}))

const mockDb = db as unknown as { booking: { findUnique: jest.Mock } }

const SECRET = 'test-secret-for-review-link'
const NOW = Date.now()
const PAST = new Date(NOW - 24 * 60 * 60 * 1000)
const FUTURE = new Date(NOW + 24 * 60 * 60 * 1000)

const booking = {
  id: 'b1',
  propertyId: 'p1',
  guestName: 'Ana Silva',
  guestEmail: 'ana@example.com',
  guestPhone: '+351912345678',
  checkOut: PAST,
  status: 'COMPLETED',
  property: { title: 'Casa M&O' },
  review: null as { id: string } | null,
}

const PII = ['Silva', 'ana@example.com', '+351912345678']
const HARDCODED_COLOUR = /\b(?:bg|text|border|ring|divide)-(?:white|black|gray)(?:-|\/|\b)/

async function render(bookingId = 'b1', token?: string) {
  if (token === undefined) delete cookieJar[reviewTokenCookieName(bookingId)]
  else cookieJar[reviewTokenCookieName(bookingId)] = token
  const element = await ReviewPage({ params: Promise.resolve({ bookingId }) })
  return renderToStaticMarkup(element)
}

beforeAll(() => {
  process.env.AUTH_SECRET = SECRET
})

beforeEach(() => {
  jest.clearAllMocks()
  locale = 'pt'
  cookieJar = {}
  process.env.AUTH_SECRET = SECRET
  mockDb.booking.findUnique.mockResolvedValue(booking)
})

afterAll(() => {
  process.env.AUTH_SECRET = 'test-auth-secret'
})

describe('/review/[bookingId] metadata', () => {
  it('is noindex and no-referrer', async () => {
    const metadata = await generateMetadata()
    expect(metadata.robots).toEqual({ index: false, follow: false })
    expect(metadata.referrer).toBe('no-referrer')
    expect(metadata.title).toBe(pt.Guest.review.metaTitle)
  })
})

describe('/review/[bookingId] page', () => {
  it('shows the generic invalid card for a missing or forged token without querying or leaking PII', async () => {
    const missing = await render('b1')
    const forged = await render('b1', 'forged')

    expect(missing).toContain(pt.Guest.review.invalidTitle)
    expect(forged).toContain(pt.Guest.review.invalidTitle)
    expect(forged).not.toContain(pt.Guest.review.submit)
    for (const secret of PII) expect(forged).not.toContain(secret)
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
  })

  it('shows the same invalid card for an unknown booking', async () => {
    mockDb.booking.findUnique.mockResolvedValue(null)
    const html = await render('b1', createReviewInviteToken('b1'))
    expect(html).toContain(pt.Guest.review.invalidTitle)
    expect(html).not.toContain(pt.Guest.review.submit)
  })

  it('shows the invalid card for cancelled or not-yet-checked-out bookings', async () => {
    const token = createReviewInviteToken('b1')
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, status: 'CANCELLED' })
    expect(await render('b1', token)).toContain(pt.Guest.review.invalidTitle)
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, checkOut: FUTURE })
    expect(await render('b1', token)).toContain(pt.Guest.review.invalidTitle)
  })

  it('renders the form from the cookie with only the first name, using Arko tokens', async () => {
    const token = createReviewInviteToken('b1')
    cookieJar[reviewTokenCookieName('b1')] = token
    const element = await ReviewPage({ params: Promise.resolve({ bookingId: 'b1' }) })
    expect(JSON.stringify(element)).not.toContain(token)
    const html = renderToStaticMarkup(element)

    expect(html).toContain(pt.Guest.review.submit)
    expect(html).toContain('Ana')
    expect(html).toContain('Casa M&amp;O')
    expect(html).not.toContain(token)
    for (const secret of PII) expect(html).not.toContain(secret)
    expect(html).toContain('bg-surface')
    expect(html).toContain('bg-primary')
    expect(html).not.toMatch(HARDCODED_COLOUR)
  })

  it('shows the already-submitted state instead of the form when a review exists', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, review: { id: 'r0' } })
    const html = await render('b1', createReviewInviteToken('b1'))

    expect(html).toContain(pt.Guest.review.alreadyTitle)
    expect(html).not.toContain(pt.Guest.review.submit)
  })

  it('translates the page in en and es', async () => {
    const token = createReviewInviteToken('b1')
    locale = 'en'
    expect(await render('b1', token)).toContain(en.Guest.review.submit)
    locale = 'es'
    expect(await render('b1', token)).toContain(es.Guest.review.submit)
  })

  it('fails closed to the invalid card with no PII and a log when the secret is missing', async () => {
    const token = createReviewInviteToken('b1')
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
    try {
      const html = await render('b1', token)
      expect(html).toContain(pt.Guest.review.invalidTitle)
      expect(html).not.toContain(pt.Guest.review.submit)
      for (const secret of PII) expect(html).not.toContain(secret)
      expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
      expect(logError).toHaveBeenCalledWith('review/[bookingId]:invite', expect.any(Error))
    } finally {
      process.env.AUTH_SECRET = SECRET
    }
  })
})
