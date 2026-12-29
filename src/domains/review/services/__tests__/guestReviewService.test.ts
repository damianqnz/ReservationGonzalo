import {
  createReviewInviteToken,
  verifyReviewInviteToken,
  ReviewInviteConfigError,
  getReviewInviteContext,
  submitGuestReview,
} from '../guestReviewService'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn() },
    review: { create: jest.fn() },
  },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock }
  review: { create: jest.Mock }
}

const SECRET = 'test-secret-for-review-link'
const NOW = new Date('2026-08-10T12:00:00Z')
const PAST_CHECKOUT = new Date('2026-08-05T10:00:00Z')
const FUTURE_CHECKOUT = new Date('2026-08-11T10:00:00Z')

const booking = {
  id: 'b1',
  propertyId: 'p1',
  guestName: 'Ana Silva',
  guestEmail: 'ana@example.com',
  guestPhone: '+351912345678',
  checkOut: PAST_CHECKOUT,
  status: 'COMPLETED',
  property: { title: 'Casa M&O' },
  review: null as { id: string } | null,
}

beforeAll(() => {
  process.env.AUTH_SECRET = SECRET
})

beforeEach(() => {
  jest.clearAllMocks()
  process.env.AUTH_SECRET = SECRET
  mockDb.booking.findUnique.mockResolvedValue(booking)
  mockDb.review.create.mockResolvedValue({ id: 'r1', isPublished: false })
})

afterAll(() => {
  process.env.AUTH_SECRET = 'test-auth-secret'
})

describe('review invite token', () => {
  it('verifies only for the booking it was issued for', () => {
    const token = createReviewInviteToken('b1')
    expect(verifyReviewInviteToken('b1', token)).toBe(true)
    expect(verifyReviewInviteToken('b2', token)).toBe(false)
  })

  it('rejects missing, empty, tampered and malformed tokens', () => {
    const token = createReviewInviteToken('b1')
    expect(verifyReviewInviteToken('b1', undefined)).toBe(false)
    expect(verifyReviewInviteToken('b1', '')).toBe(false)
    expect(verifyReviewInviteToken('b1', `${token}x`)).toBe(false)
    expect(verifyReviewInviteToken('b1', token.slice(0, -1))).toBe(false)
    expect(verifyReviewInviteToken('b1', 'not-a-token')).toBe(false)
  })

  it('is domain separated: a guest access token for the same booking id does not verify', () => {
    const { createHmac } = jest.requireActual<typeof import('node:crypto')>('node:crypto')
    const guestToken = createHmac('sha256', SECRET).update('guest-access:b1').digest('base64url')
    const reviewToken = createReviewInviteToken('b1')
    expect(reviewToken).not.toBe(guestToken)
    expect(verifyReviewInviteToken('b1', guestToken)).toBe(false)
  })

  it('rejects a token signed with another secret', () => {
    const token = createReviewInviteToken('b1')
    process.env.AUTH_SECRET = 'another-secret'
    try {
      expect(verifyReviewInviteToken('b1', token)).toBe(false)
    } finally {
      process.env.AUTH_SECRET = SECRET
    }
  })

  it('fails closed when the signing secret is missing', () => {
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
    try {
      expect(() => createReviewInviteToken('b1')).toThrow(ReviewInviteConfigError)
      expect(() => verifyReviewInviteToken('b1', 'anything')).toThrow(ReviewInviteConfigError)
    } finally {
      process.env.AUTH_SECRET = SECRET
    }
  })
})

describe('getReviewInviteContext', () => {
  const token = () => createReviewInviteToken('b1')

  it('returns null for a forged or missing token without reading the booking', async () => {
    expect(await getReviewInviteContext('b1', 'forged', NOW)).toBeNull()
    expect(await getReviewInviteContext('b1', undefined, NOW)).toBeNull()
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
  })

  it('returns the first name and property title for a real booking past checkout', async () => {
    expect(await getReviewInviteContext('b1', token(), NOW)).toEqual({
      bookingId: 'b1',
      firstName: 'Ana',
      propertyTitle: 'Casa M&O',
      alreadyReviewed: false,
    })
  })

  it('returns null for an unknown booking', async () => {
    mockDb.booking.findUnique.mockResolvedValue(null)
    expect(await getReviewInviteContext('b1', token(), NOW)).toBeNull()
  })

  it('returns null for a cancelled booking', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, status: 'CANCELLED' })
    expect(await getReviewInviteContext('b1', token(), NOW)).toBeNull()
  })

  it('returns null when checkout has not passed yet', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, checkOut: FUTURE_CHECKOUT })
    expect(await getReviewInviteContext('b1', token(), NOW)).toBeNull()
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, checkOut: NOW })
    expect(await getReviewInviteContext('b1', token(), NOW)).toBeNull()
  })

  it('flags a booking whose review already exists', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, review: { id: 'r0' } })
    expect(await getReviewInviteContext('b1', token(), NOW)).toMatchObject({ alreadyReviewed: true })
  })
})

describe('submitGuestReview', () => {
  const input = () => ({
    bookingId: 'b1',
    token: createReviewInviteToken('b1'),
    rating: 5,
    comment: '  Muito bom!  ',
    now: NOW,
  })

  it('creates an unpublished website review with only the first name and no guest contact data', async () => {
    const outcome = await submitGuestReview(input())

    expect(outcome).toEqual({ status: 'created', reviewId: 'r1' })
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
    const stored = JSON.stringify(mockDb.review.create.mock.calls[0][0])
    expect(stored).not.toContain('ana@example.com')
    expect(stored).not.toContain('+351912345678')
    expect(stored).not.toContain('Silva')
  })

  it('rejects a forged token without querying the booking or storing anything', async () => {
    const outcome = await submitGuestReview({ ...input(), token: 'forged' })
    expect(outcome).toEqual({ status: 'invalid' })
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects an unknown booking exactly like an invalid token', async () => {
    mockDb.booking.findUnique.mockResolvedValue(null)
    expect(await submitGuestReview(input())).toEqual({ status: 'invalid' })
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('rejects cancelled and not-yet-checked-out bookings without storing anything', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, status: 'CANCELLED' })
    expect(await submitGuestReview(input())).toEqual({ status: 'invalid' })

    mockDb.booking.findUnique.mockResolvedValue({ ...booking, checkOut: FUTURE_CHECKOUT })
    expect(await submitGuestReview(input())).toEqual({ status: 'invalid' })
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('reports a duplicate when the booking already has a review', async () => {
    mockDb.booking.findUnique.mockResolvedValue({ ...booking, review: { id: 'r0' } })
    expect(await submitGuestReview(input())).toEqual({ status: 'duplicate' })
    expect(mockDb.review.create).not.toHaveBeenCalled()
  })

  it('maps a concurrent duplicate insert (P2002) to duplicate instead of a server error', async () => {
    mockDb.review.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }))
    expect(await submitGuestReview(input())).toEqual({ status: 'duplicate' })
  })

  it('logs and rethrows non-duplicate storage errors', async () => {
    mockDb.review.create.mockRejectedValue(new Error('db down'))
    await expect(submitGuestReview(input())).rejects.toThrow('db down')
    expect(logError).toHaveBeenCalledWith('ReviewService/submitGuestReview', expect.any(Error))
  })
})
