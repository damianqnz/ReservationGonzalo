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
  logGuestAccess,
  GuestAccessConfigError,
  maskGuestName,
  GUEST_ACCESS_MAX_AGE,
} from '../guestService'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import Stripe from 'stripe'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findUnique: jest.fn(), findFirst: jest.fn() },
    guestAccess: { create: jest.fn() },
  },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockRetrieve = jest.fn()
jest.mock('stripe', () => jest.fn(() => ({ paymentIntents: { retrieve: (...args: unknown[]) => mockRetrieve(...args) } })))

const mockDb = db as unknown as {
  booking: { findUnique: jest.Mock; findFirst: jest.Mock }
  guestAccess: { create: jest.Mock }
}

const BOOKING = { id: 'b1', confirmationCode: 'RG-AAAAAA', guestEmail: 'ana@a.com', paymentIntentId: 'pi_123' }

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret-for-guest-access'
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
})

beforeEach(() => {
  jest.clearAllMocks()
  // Stripe knows the secret of pi_123
  mockRetrieve.mockImplementation(async (id: string) => ({ id, client_secret: `${id}_secret_abc` }))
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

  it('is false for empty strings, even when both are empty (L12 R3-002)', () => {
    expect(confirmationCodesMatch('', '')).toBe(false)
    expect(confirmationCodesMatch('', 'RG-AAAAAA')).toBe(false)
  })

  it('is false, without throwing, when the lengths differ', () => {
    expect(confirmationCodesMatch('RG-AAAAAA', 'RG-AAAAA')).toBe(false)
    expect(confirmationCodesMatch('RG-AAAAAA', '')).toBe(false)
  })
})

// ─── Confirmation page proof (Stripe payment_intent) ─────────────────────────

describe('findGuestBookingByPaymentProof (L12 R1-003: verified against Stripe)', () => {
  it('returns the booking when the client secret is the one Stripe holds for the stored PaymentIntent', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abc' })).toEqual(BOOKING)
    expect(mockRetrieve).toHaveBeenCalledWith('pi_123')
  })

  it('also accepts the payment_intent id when it agrees with the client secret', async () => {
    expect(
      await findGuestBookingByPaymentProof('b1', { paymentIntent: 'pi_123', clientSecret: 'pi_123_secret_abc' })
    ).toEqual(BOOKING)
  })

  it('rejects a bare payment_intent id without the client secret, and never calls Stripe or the database', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { paymentIntent: 'pi_123' })).toBeNull()
    expect(mockRetrieve).not.toHaveBeenCalled()
    expect(mockDb.booking.findFirst).not.toHaveBeenCalled()
  })

  it('rejects a client secret that is not the one Stripe holds (guessable id with a made-up suffix)', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_guess' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abcd' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_ab' })).toBeNull()
  })

  it('rejects a payment_intent that disagrees with the id inside the client secret', async () => {
    expect(
      await findGuestBookingByPaymentProof('b1', { paymentIntent: 'pi_other', clientSecret: 'pi_123_secret_abc' })
    ).toBeNull()
  })

  it('returns null for a payment intent that belongs to another booking, without asking Stripe', async () => {
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_other_secret_abc' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b2', { clientSecret: 'pi_123_secret_abc' })).toBeNull()
    expect(mockRetrieve).not.toHaveBeenCalled()
  })

  it('returns null without querying when no usable proof is given', async () => {
    expect(await findGuestBookingByPaymentProof('b1', {})).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { paymentIntent: '', clientSecret: '' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: '_secret_abc' })).toBeNull()
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123' })).toBeNull()
    expect(mockDb.booking.findFirst).not.toHaveBeenCalled()
    expect(mockRetrieve).not.toHaveBeenCalled()
  })

  it('fails closed and logs when Stripe cannot be reached', async () => {
    const failure = new Error('stripe down')
    mockRetrieve.mockRejectedValue(failure)
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abc' })).toBeNull()
    expect(logError).toHaveBeenCalledWith('guestService:verifyPaymentProof', failure)
  })

  it('builds the Stripe client with a short timeout and no retries, and fails closed when retrieve rejects', async () => {
    const MockStripe = Stripe as unknown as jest.Mock
    mockRetrieve.mockRejectedValue(new Error('timeout'))
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abc' })).toBeNull()
    const options = MockStripe.mock.calls[0][1]
    expect(options.timeout).toBeLessThanOrEqual(10000)
    expect(options.maxNetworkRetries).toBe(0)
  })

  it('fails closed when Stripe returns no client secret', async () => {
    mockRetrieve.mockResolvedValue({ id: 'pi_123' })
    expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abc' })).toBeNull()
  })

  it('fails closed and logs when STRIPE_SECRET_KEY is missing', async () => {
    const key = process.env.STRIPE_SECRET_KEY
    delete process.env.STRIPE_SECRET_KEY
    try {
      expect(await findGuestBookingByPaymentProof('b1', { clientSecret: 'pi_123_secret_abc' })).toBeNull()
      expect(logError).toHaveBeenCalledWith('guestService:verifyPaymentProof', expect.any(Error))
    } finally {
      process.env.STRIPE_SECRET_KEY = key
    }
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
        clientSecret: 'pi_123_secret_abc',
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
      await findGuestBookingByConfirmationProof('b1', { clientSecret: 'pi_other_secret_abc', code: 'RG-AAAAAA', accessToken: token })
    ).toEqual(BOOKING)
  })

  it('falls back to the access proof when no payment proof is present at all', async () => {
    const token = createGuestAccessToken('RG-AAAAAA')

    expect(
      await findGuestBookingByConfirmationProof('b1', { code: 'RG-AAAAAA', accessToken: token })
    ).toEqual(BOOKING)
  })

  it('a bare payment_intent id is no proof: it falls through to the access proof, or to null (L12 R1-003)', async () => {
    expect(await findGuestBookingByConfirmationProof('b1', { paymentIntent: 'pi_123' })).toBeNull()
    expect(
      await findGuestBookingByConfirmationProof('b1', {
        paymentIntent: 'pi_123',
        code: 'RG-AAAAAA',
        accessToken: createGuestAccessToken('RG-AAAAAA'),
      })
    ).toEqual(BOOKING)
    expect(mockRetrieve).not.toHaveBeenCalled()
  })

  it('returns null when the code is absent, even with an unusable token, and never queries the database', async () => {
    expect(await findGuestBookingByConfirmationProof('b1', { accessToken: createGuestAccessToken('RG-AAAAAA') })).toBeNull()
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
    expect(mockDb.booking.findFirst).not.toHaveBeenCalled()
  })

  it('returns null when neither proof matches (generic no-PII card)', async () => {
    expect(
      await findGuestBookingByConfirmationProof('b1', { clientSecret: 'pi_other_secret_abc', code: 'RG-AAAAAA', accessToken: undefined })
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

describe('findGuestBookingByConfirmationProof — tells the page which proof matched', () => {
  it('signals a verified Stripe payment only', async () => {
    const onPaid = jest.fn()
    await findGuestBookingByConfirmationProof('b1', { clientSecret: 'pi_123_secret_abc' }, onPaid)
    expect(onPaid).toHaveBeenCalledTimes(1)

    onPaid.mockClear()
    await findGuestBookingByConfirmationProof(
      'b1',
      { clientSecret: 'pi_123_secret_wrong', code: 'RG-AAAAAA', accessToken: createGuestAccessToken('RG-AAAAAA') },
      onPaid,
    )
    expect(onPaid).not.toHaveBeenCalled()
  })
})

// ─── Audit write and signing secret ──────────────────────────────────────────

describe('logGuestAccess (L11 R4-2)', () => {
  const entry = { email: 'ana@a.com', confirmationCode: 'RG-AAAAAA', bookingId: 'b1', ipAddress: '1.2.3.4' }

  it('writes the audit row', async () => {
    mockDb.guestAccess.create.mockResolvedValue({})
    await logGuestAccess(entry)
    expect(mockDb.guestAccess.create).toHaveBeenCalledWith({ data: entry })
  })

  it('never fails the caller: a rejected write is reported through logError', async () => {
    const failure = new Error('audit table down')
    mockDb.guestAccess.create.mockRejectedValue(failure)
    await expect(logGuestAccess(entry)).resolves.toBeUndefined()
    expect(logError).toHaveBeenCalledWith('guestService:logGuestAccess', failure, { bookingId: 'b1' })
  })

  it('never fails the caller: a synchronous throw is reported too', async () => {
    const failure = new Error('client closed')
    mockDb.guestAccess.create.mockImplementation(() => { throw failure })
    await expect(logGuestAccess(entry)).resolves.toBeUndefined()
    expect(logError).toHaveBeenCalledWith('guestService:logGuestAccess', failure, { bookingId: 'b1' })
  })
})

describe('missing signing secret (L12 R4-2)', () => {
  const restore = { auth: process.env.AUTH_SECRET, next: process.env.NEXTAUTH_SECRET }
  beforeEach(() => {
    delete process.env.AUTH_SECRET
    delete process.env.NEXTAUTH_SECRET
  })
  afterEach(() => {
    process.env.AUTH_SECRET = restore.auth
    if (restore.next === undefined) delete process.env.NEXTAUTH_SECRET
    else process.env.NEXTAUTH_SECRET = restore.next
  })

  it('throws a GuestAccessConfigError that callers can recognise', () => {
    const caught = (fn: () => unknown): unknown => {
      try {
        fn()
      } catch (error) {
        return error
      }
      return undefined
    }
    expect(caught(() => createGuestAccessToken('RG-AAAAAA'))).toBeInstanceOf(GuestAccessConfigError)
    expect(caught(() => verifyGuestAccessToken('RG-AAAAAA', '9999999999.sig'))).toBeInstanceOf(GuestAccessConfigError)
  })
})

describe('maskGuestName (L12 R1-001)', () => {
  it('keeps the first name and only the initial of the rest', () => {
    expect(maskGuestName('Ana A')).toBe('Ana A.')
    expect(maskGuestName('Ana Maria Silva')).toBe('Ana S.')
    expect(maskGuestName('  ana   souza ')).toBe('ana s.')
  })

  it('does not invent an initial for a single name and tolerates an empty one', () => {
    expect(maskGuestName('Ana')).toBe('Ana')
    expect(maskGuestName('   ')).toBe('')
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
