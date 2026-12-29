import { NextRequest } from 'next/server'
import { POST } from '@/app/api/reviews/submit/route'
import { db } from '@/shared/lib/db'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { createReviewInviteToken } from '@/domains/review/services/guestReviewService'
import { reviewTokenCookieName } from '@/domains/review/lib/reviewTokenCookie'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn() },
    review: { create: jest.fn() },
  },
}))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock }
  review: { create: jest.Mock }
}
const mockLimit = checkRateLimit as jest.Mock

const SECRET = 'test-secret-for-review-link'
const NOW = new Date()
const PAST = new Date(NOW.getTime() - 24 * 60 * 60 * 1000)
const FUTURE = new Date(NOW.getTime() + 24 * 60 * 60 * 1000)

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

const INVALID_LINK = { data: null, error: 'Review link is invalid or unavailable.' }

function post(
  body: unknown,
  headers: Record<string, string> = {},
  cookie: string | null = `${reviewTokenCookieName('b1')}=${createReviewInviteToken('b1')}`,
) {
  return POST(
    new NextRequest('http://localhost/api/reviews/submit', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '9.9.9.9, 203.0.113.7',
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    bookingId: 'b1',
    rating: 5,
    comment: 'Muito bom!',
    ...overrides,
  }
}

beforeAll(() => {
  process.env.AUTH_SECRET = SECRET
})

beforeEach(() => {
  jest.clearAllMocks()
  process.env.AUTH_SECRET = SECRET
  mockLimit.mockResolvedValue(true)
  mockDb.booking.findUnique.mockResolvedValue(booking)
  mockDb.review.create.mockResolvedValue({ id: 'r1', isPublished: false })
})

afterAll(() => {
  process.env.AUTH_SECRET = 'test-auth-secret'
})

describe('POST /api/reviews/submit rate limit', () => {
  it('limits 5 submissions / 10 min keyed by the trusted client IP', async () => {
    await post(validBody())
    expect(mockLimit).toHaveBeenCalledWith('review-submit:203.0.113.7', 5, 10 * 60 * 1000)
  })

  it('answers 429 and stores nothing when limited, before reading the body', async () => {
    mockLimit.mockResolvedValue(false)
    const res = await post('not-json')

    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ data: null, error: 'Too many requests. Please try again later.' })
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })
})

describe('POST /api/reviews/submit token and eligibility', () => {
  it('rejects a forged cookie token with the generic invalid-link answer and stores nothing', async () => {
    const res = await post(validBody(), {}, `${reviewTokenCookieName('b1')}=forged`)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual(INVALID_LINK)
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects a missing token cookie with the generic 404 and stores nothing', async () => {
    const res = await post(validBody(), {}, null)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual(INVALID_LINK)
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects a cookie issued for another booking with the generic 404', async () => {
    const res = await post(
      validBody(),
      {},
      `${reviewTokenCookieName('b2')}=${createReviewInviteToken('b2')}`,
    )
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual(INVALID_LINK)
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('does not distinguish an unknown booking from a bad token', async () => {
    mockDb.booking.findUnique.mockResolvedValue(null)
    const forged = await post(validBody(), {}, `${reviewTokenCookieName('b1')}=forged`)
    const unknown = await post(validBody())

    expect(unknown.status).toBe(forged.status)
    expect(await unknown.json()).toEqual(await forged.json())
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects a cancelled booking with the same generic answer and stores nothing', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, status: 'CANCELLED' })
    const res = await post(validBody())
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual(INVALID_LINK)
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects a booking whose checkout has not passed and stores nothing', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, checkOut: FUTURE })
    const res = await post(validBody())
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual(INVALID_LINK)
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })
})

describe('POST /api/reviews/submit CSRF protection', () => {
  it('rejects a cross-origin Origin header with 403 and stores nothing', async () => {
    const res = await post(validBody(), { origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ data: null, error: 'Forbidden.' })
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('accepts a same-origin submission behind a TLS proxy (Host/x-forwarded-host/https)', async () => {
    const res = await post(validBody(), {
      host: 'app.example.com',
      'x-forwarded-host': 'app.example.com',
      'x-forwarded-proto': 'https',
      origin: 'https://app.example.com',
    })

    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ data: { id: 'r1', isPublished: false }, error: null })
    expect(mockDb.review.create).toHaveBeenCalledTimes(1)
  })

  it('rejects a cross-origin Origin behind a TLS proxy with 403 and stores nothing', async () => {
    const res = await post(validBody(), {
      host: 'app.example.com',
      'x-forwarded-host': 'app.example.com',
      'x-forwarded-proto': 'https',
      origin: 'https://evil.example',
    })

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ data: null, error: 'Forbidden.' })
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects a non-JSON content type with 415 and stores nothing', async () => {
    const res = await post(validBody(), { 'content-type': 'text/plain' })
    expect(res.status).toBe(415)
    expect(await res.json()).toEqual({ data: null, error: 'Unsupported Media Type.' })
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })
})

describe('POST /api/reviews/submit validation', () => {
  const invalidBodies: [string, Record<string, unknown>][] = [
    ['rating below 1', { rating: 0 }],
    ['rating above 5', { rating: 6 }],
    ['non-integer rating', { rating: 4.5 }],
    ['missing rating', { rating: undefined }],
    ['empty comment', { comment: '' }],
    ['blank comment', { comment: '   ' }],
    ['comment too long', { comment: 'a'.repeat(2001) }],
    ['empty booking id', { bookingId: '' }],
  ]

  it.each(invalidBodies)('rejects %s with 400 details and stores nothing', async (_name, overrides) => {
    const res = await post(validBody(overrides))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.data).toBeNull()
    expect(typeof body.error).toBe('string')
    expect(body.error).not.toBe('')
    expect(body.details && typeof body.details).toBe('object')
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON without touching the database', async () => {
    const res = await post('{not json')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ data: null, error: 'Invalid JSON body.' })
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })
})

describe('POST /api/reviews/submit duplicates', () => {
  it('answers 409 when the booking already has a review, storing nothing new', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, review: { id: 'r0' } })
    const res = await post(validBody())

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      data: null,
      error: 'A review has already been submitted for this booking.',
    })
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('answers 409 for a concurrent duplicate insert (P2002)', async () => {
    mockDb.review.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }))
    const res = await post(validBody())

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({
      data: null,
      error: 'A review has already been submitted for this booking.',
    })
    expect(mockDb.review.create).toHaveBeenCalledTimes(1)
  })
})

describe('POST /api/reviews/submit success and failure', () => {
  it('creates an unpublished review and returns no guest PII', async () => {
    const res = await post(validBody({ comment: '  Muito bom!  ' }), { origin: 'http://localhost' })

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body).toEqual({ data: { id: 'r1', isPublished: false }, error: null })
    expect(mockDb.review.create).toHaveBeenCalledWith({
      data: {
        propertyId: 'p1',
        bookingId: 'b1',
        guestName: 'Ana',
        rating: 5,
        comment: 'Muito bom!',
        isPublished: false,
        isRejected: false,
        source: 'WEBSITE',
      },
    })
    const serialized = JSON.stringify(body)
    expect(serialized).not.toContain('ana@example.com')
    expect(serialized).not.toContain('+351912345678')
    expect(serialized).not.toContain('Silva')
  })

  it('fails closed with 503 and no database write when the signing secret is missing', async () => {
    const cookie = `${reviewTokenCookieName('b1')}=${createReviewInviteToken('b1')}`
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
    try {
      const res = await post({ bookingId: 'b1', rating: 5, comment: 'Muito bom!' }, {}, cookie)
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ data: null, error: 'Service temporarily unavailable.' })
      expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
      expect(mockDb.review.create).not.toHaveBeenCalled()
      expect(logError).toHaveBeenCalledWith('API/reviews/submit', expect.any(Error))
    } finally {
      process.env.AUTH_SECRET = SECRET
    }
  })

  it('returns a generic 500 without leaking details when storage fails', async () => {
    mockDb.review.create.mockRejectedValue(new Error('db down'))
    const res = await post(validBody())

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Internal Server Error' })
    expect(logError).toHaveBeenCalledWith('API/reviews/submit', expect.any(Error))
  })
})
