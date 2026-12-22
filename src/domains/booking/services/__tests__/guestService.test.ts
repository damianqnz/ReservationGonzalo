import {
  createGuestAccessToken,
  verifyGuestAccessToken,
  guestAccessCookieName,
  findGuestBookingWithAccess,
  findGuestBookingByPaymentProof,
  findGuestBookingByAccessProof,
  findGuestBookingByConfirmationProof,
  findGuestBookingByEmailAndCode,
  confirmationCodesMatch,
  GUEST_ACCESS_MAX_AGE,
} from '../guestService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn(), findFirst: jest.fn() },
  },
}))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; findFirst: jest.Mock }
}

const BOOKING = { id: 'b1', confirmationCode: 'RG-AAAAAA', guestEmail: 'ana@a.com', paymentIntentId: 'pi_123' }

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret-for-guest-access'
})

beforeEach(() => {
  jest.clearAllMocks()
  // Behaves like the table: matches only when every given filter equals the stored value
  mockDb.booking.findUnique.mockImplementation(async ({ where }: { where: { confirmationCode?: string } }) =>
    where.confirmationCode === BOOKING.confirmationCode ? BOOKING : null
  )
  mockDb.booking.findFirst.mockImplementation(
    async ({ where }: { where: { id?: string; paymentIntentId?: string } }) =>
      where.id === BOOKING.id && where.paymentIntentId === BOOKING.paymentIntentId ? BOOKING : null
  )
})

// ─── Guest access token (proof of a successful email + code lookup) ──────────

describe('guest access token', () => {
  it('verifies for the code it was issued for', () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    expect(verifyGuestAccessToken('RG-AAAAAA', token)).toBe(true)
  })

  it('is rejected for a different code', () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    expect(verifyGuestAccessToken('RG-BBBBBB', token)).toBe(false)
  })

  it('is rejected when missing or empty', () => {
    expect(verifyGuestAccessToken('RG-AAAAAA', undefined)).toBe(false)
    expect(verifyGuestAccessToken('RG-AAAAAA', '')).toBe(false)
  })

  it('is rejected when the signature or the expiry is tampered with', () => {
    const [exp, sig] = createGuestAccessToken('RG-AAAAAA').split('.')
    expect(verifyGuestAccessToken('RG-AAAAAA', `${exp}.${sig}x`)).toBe(false)
    expect(verifyGuestAccessToken('RG-AAAAAA', `${Number(exp) + 3600}.${sig}`)).toBe(false)
    expect(verifyGuestAccessToken('RG-AAAAAA', 'garbage')).toBe(false)
  })

  it('expires after the max age', () => {
    const now = Date.now()
    const token = createGuestAccessToken('RG-AAAAAA', now)
    expect(verifyGuestAccessToken('RG-AAAAAA', token, now + (GUEST_ACCESS_MAX_AGE - 1) * 1000)).toBe(true)
    expect(verifyGuestAccessToken('RG-AAAAAA', token, now + (GUEST_ACCESS_MAX_AGE + 1) * 1000)).toBe(false)
  })

  it('is rejected when signed with a different secret', () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    process.env.AUTH_SECRET = 'another-secret'
    try {
      expect(verifyGuestAccessToken('RG-AAAAAA', token)).toBe(false)
    } finally {
      process.env.AUTH_SECRET = 'test-secret-for-guest-access'
    }
  })

  it('uses a cookie name that is safe for any code', () => {
    expect(guestAccessCookieName('RG-AAAAAA')).toBe('rg_guest_RG-AAAAAA')
    expect(guestAccessCookieName('RG-A;B C=')).toMatch(/^rg_guest_[A-Za-z0-9_-]*$/)
  })
})

describe('findGuestBookingWithAccess', () => {
  it('returns the booking when the token proves access to that code', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    expect(await findGuestBookingWithAccess('RG-AAAAAA', token)).toEqual(BOOKING)
  })

  it('returns null and never queries the database without a valid token', async () => {
    expect(await findGuestBookingWithAccess('RG-AAAAAA', undefined)).toBeNull()
    expect(await findGuestBookingWithAccess('RG-AAAAAA', createGuestAccessToken('RG-BBBBBB'))).toBeNull()
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
  })
})

describe('confirmationCodesMatch', () => {
  it('is true only for identical codes', () => {
    expect(confirmationCodesMatch('RG-AAAAAA', 'RG-AAAAAA')).toBe(true)
    expect(confirmationCodesMatch('RG-AAAAAA', 'RG-AAAAAB')).toBe(false)
  })

  it('is false, without throwing, when the lengths differ', () => {
    expect(confirmationCodesMatch('RG-AAAAAA', 'RG-AAAAA')).toBe(false)
    expect(confirmationCodesMatch('RG-AAAAAA', '')).toBe(false)
  })
})

// ─── Confirmation page proof (Stripe payment_intent) ─────────────────────────

describe('findGuestBookingByPaymentProof', () => {
  it('returns the booking when payment_intent matches the stored paymentIntentId', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { paymentIntent: 'pi_123' })).toEqual(BOOKING)
  })

  it('derives the payment intent id from payment_intent_client_secret', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abc' })).toEqual(BOOKING)
  })

  it('returns null for a payment intent that belongs to another booking', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { paymentIntent: 'pi_other' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b2', { paymentIntent: 'pi_123' })).toBeNull()
  })

  it('returns null without querying when no usable proof is given', async () => {
    expect(await findGuestBookingByPaymentProof('b1', {})).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { paymentIntent: '', clientSecret: '' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: '_secret_abc' })).toBeNull()
    expect(mockDb.booking.findFirst).not.toHaveBeenCalled()
  })
})

// ─── Confirmation page proof for a booking confirmed without payment (100% coupon) ───

describe('findGuestBookingByAccessProof', () => {
  it('returns the booking when the signed token is for its code and the id matches', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    expect(await findGuestBookingByAccessProof('b1', 'RG-AAAAAA', token)).toEqual(BOOKING)
  })

  it('returns null for a token issued for another code, a missing token, or a bare id', async () => {
    expect(await findGuestBookingByAccessProof('b1', 'RG-AAAAAA', createGuestAccessToken('RG-BBBBBB'))).toBeNull()
    expect(await findGuestBookingByAccessProof('b1', 'RG-AAAAAA', undefined)).toBeNull()
    expect(await findGuestBookingByAccessProof('b1', undefined, createGuestAccessToken('RG-AAAAAA'))).toBeNull()
  })

  it('returns null when the booking behind the code is a different id (no cross-booking read)', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    expect(await findGuestBookingByAccessProof('b2', 'RG-AAAAAA', token)).toBeNull()
  })
})

// ─── Confirmation page proof precedence (L14 R3-007) ─────────────────────

describe('findGuestBookingByConfirmationProof — /confirmacion precedence', () => {
  it('returns the booking when the Stripe payment proof matches, without consulting the access proof', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')

    expect(
      await findGuestBookingByConfirmationProof('b1', {
        paymentIntent: 'pi_123',
        code: 'RG-AAAAAA',
        accessToken: token,
      })
    ).toEqual(BOOKING)
    // the signed-cookie lookup never ran: the payment proof already decided
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
  })

  it('derives the payment intent from payment_intent_client_secret before any code fallback', async () => {
    expect(
      await findGuestBookingByConfirmationProof('b1', { clientSecret: 'pi_123_secret_abc', code: 'RG-AAAAAA' })
    ).toEqual(BOOKING)
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
  })

  it('falls back to the code + signed access token when no payment proof matches', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')

    expect(
      await findGuestBookingByConfirmationProof('b1', { paymentIntent: 'pi_other', code: 'RG-AAAAAA', accessToken: token })
    ).toEqual(BOOKING)
  })

  it('falls back to the access proof when no payment proof is present at all', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')

    expect(
      await findGuestBookingByConfirmationProof('b1', { code: 'RG-AAAAAA', accessToken: token })
    ).toEqual(BOOKING)
  })

  it('returns null when the code is absent, even with an unusable token, and never queries the database', async () => {
    expect(await findGuestBookingByConfirmationProof('b1', { accessToken: createGuestAccessToken('RG-AAAAAA') })).toBeNull()
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.booking.findFirst).not.toHaveBeenCalled()
  })

  it('returns null when neither proof matches (generic no-PII card)', async () => {
    expect(
      await findGuestBookingByConfirmationProof('b1', { paymentIntent: 'pi_other', code: 'RG-AAAAAA', accessToken: undefined })
    ).toBeNull()
    expect(
      await findGuestBookingByConfirmationProof('b1', { code: 'RG-AAAAAA', accessToken: createGuestAccessToken('RG-BBBBBB') })
    ).toBeNull()
  })

  it('never returns a booking whose access proof belongs to another id', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')
    expect(
      await findGuestBookingByConfirmationProof('b2', { code: 'RG-AAAAAA', accessToken: token })
    ).toBeNull()
  })
})

// ─── PRESERVE: existing lookup keeps requiring both email and code ───────────

describe('findGuestBookingByEmailAndCode (preserved)', () => {
  it('filters on both the code and the email, case-insensitively', async () => {
    mockDb.booking.findFirst.mockResolvedValue(BOOKING)
    await findGuestBookingByEmailAndCode('ANA@a.com', 'RG-AAAAAA')
    expect(mockDb.booking.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { confirmationCode: 'RG-AAAAAA', guestEmail: { equals: 'ANA@a.com', mode: 'insensitive' } },
      })
    )
  })
})
