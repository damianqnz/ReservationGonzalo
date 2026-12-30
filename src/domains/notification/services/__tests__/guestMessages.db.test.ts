/**
 * @jest-environment node
 *
 * Guest messages against a real Postgres, with Resend faked at its client.
 * Runs only against the throwaway database on localhost:55432; skipped everywhere else.
 */
const mockRun = `msg${Date.now().toString(36)}`
type Payload = { to: string; subject: string; react: { props: Record<string, unknown> } }
type Sent = [Payload, { idempotencyKey?: string }]
const send = jest.fn()

// The generated client imports the ESM build of its query compiler, which Jest cannot load
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.js'),
)
jest.mock('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs', () =>
  jest.requireActual('@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'),
)
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send } })) }))
jest.mock('react-email', () => new Proxy({}, { get: () => () => null }))
jest.mock('next-intl', () => ({
  createTranslator: ({ locale }: { locale: string }) =>
    Object.assign((key: string) => `${locale}:${key}`, { rich: (key: string) => key }),
}))
jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: () => undefined })) }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))

const onThrowawayDb = /@(localhost|127\.0\.0\.1):55432\//.test(process.env.DATABASE_URL ?? '')
const suite = onThrowawayDb ? describe : describe.skip

/* eslint-disable @typescript-eslint/no-require-imports */
const load = () => ({
  db: (require('@/shared/lib/db') as typeof import('@/shared/lib/db')).db,
  service: require('../guestMessageService') as typeof import('../guestMessageService'),
  emails: require('../emailService') as typeof import('../emailService'),
  guest: require('@/domains/booking/services/guestService') as typeof import('@/domains/booking/services/guestService'),
})

suite('guest messages (real database)', () => {
  let m: ReturnType<typeof load>
  let ownerId = ''
  let propertyId = ''
  let n = 0

  const ACCESS = {
    accessCode: '4321#',
    wifiName: 'CasaNet',
    wifiPassword: 'sol-e-mar',
    floor: '2',
    accessInstructions: 'Blue door',
    contactPhone: '+351900000000',
  }
  const at = (iso: string) => new Date(iso)
  const MINUTE = 60_000
  const HOUR = 60 * MINUTE
  // Check-in 10 June 2027 at 15:00 in Lisbon (14:00Z); details are due 24 h before
  const DUE = at('2027-06-09T14:00:00Z')
  const later = (ms: number, from = DUE) => new Date(from.getTime() + ms)

  async function booking(data: Record<string, unknown> = {}) {
    n += 1
    return m.db.booking.create({
      data: {
        propertyId,
        confirmationCode: `${mockRun}-${n}`,
        guestName: 'Ana',
        guestEmail: `ana${n}@${mockRun}.test`,
        guestLocale: 'es',
        guestCount: 2,
        checkIn: at('2027-06-10T00:00:00Z'),
        checkOut: at('2027-06-14T00:00:00Z'),
        nights: 4,
        pricePerNight: 100,
        totalPrice: 400,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        ...data,
      },
    })
  }
  const rows = (bookingId: string) =>
    m.db.bookingMessage.findMany({ where: { bookingId }, orderBy: { createdAt: 'asc' } })
  const calls = () => send.mock.calls as unknown as Sent[]
  const run = (id: string, now = DUE, extra: Record<string, unknown> = {}) =>
    m.service.sendDueAccessDetails({ bookingIds: [id], now, ...extra })
  const manual = (id: string, now = DUE, confirmUnpaid = false) =>
    m.service.sendAccessManually(id, { confirmUnpaid, now })
  const ok = async () => ({ data: { id: 'email' }, error: null })
  const rejected = (statusCode: number | null, name: string) => async () => ({
    data: null,
    error: { statusCode, name, message: 'provider text about ana@secret.test' },
  })

  beforeAll(async () => {
    m = load()
    const owner = await m.db.user.create({ data: { email: `host@${mockRun}.test`, role: 'OWNER' } })
    ownerId = owner.id
    const property = await m.db.property.create({
      data: {
        ownerId,
        title: 'Casa Alfama',
        slug: mockRun,
        description: 'Test property',
        address: 'Rua 1',
        city: 'Lisboa',
        pricePerNight: 100,
      },
    })
    propertyId = property.id
  })

  beforeEach(async () => {
    process.env.RESEND_API_KEY = 're_test'
    process.env.RESEND_FROM_EMAIL = 'from@x.pt'
    delete process.env.OWNER_EMAIL
    send.mockReset().mockImplementation(ok)
    jest.restoreAllMocks()
    jest.spyOn(console, 'error').mockImplementation(() => {})
    await m.db.property.update({
      where: { id: propertyId },
      data: { ...ACCESS, accessAutoSend: true, accessSendHoursBefore: 24, checkInTime: '15:00', checkOutTime: '11:00' },
    })
  })

  afterAll(async () => {
    await m.db.notification.deleteMany({ where: { userId: ownerId } })
    await m.db.booking.deleteMany({ where: { propertyId } })
    await m.db.property.delete({ where: { id: propertyId } })
    await m.db.user.delete({ where: { id: ownerId } })
    await m.db.$disconnect()
  })

  describe('automatic access details', () => {
    it('sends nothing a minute early and one complete email when due, in the guest language', async () => {
      const b = await booking()
      expect(await run(b.id, later(-MINUTE))).toEqual({ sent: 0, failed: 0, missing: 0 })
      expect(send).not.toHaveBeenCalled()
      expect(await rows(b.id)).toEqual([])

      expect(await run(b.id)).toEqual({ sent: 1, failed: 0, missing: 0 })

      expect(send).toHaveBeenCalledTimes(1)
      const [payload, options] = calls()[0]
      expect(payload.to).toBe(b.guestEmail)
      expect(payload.subject).toBe('es:checkin.subject')
      expect(payload.react.props.data).toMatchObject(ACCESS)
      expect(payload.react.props.link).toContain('/api/guest/access?token=')
      expect(options.idempotencyKey).toBeTruthy()
      const [row] = await rows(b.id)
      expect(row).toMatchObject({ kind: 'ACCESS_DETAILS', trigger: 'AUTO', status: 'SENT', attempts: 1, failureReason: null })
      expect(row.sentAt).toEqual(DUE)
      expect(JSON.stringify(row)).not.toMatch(/4321#|sol-e-mar/)
    })

    it('never sends twice, across repeated and concurrent runs', async () => {
      const b = await booking()
      await Promise.all(Array.from({ length: 6 }, () => run(b.id)))
      await run(b.id, later(HOUR))
      expect(send).toHaveBeenCalledTimes(1)
      expect(await rows(b.id)).toHaveLength(1)
    })

    it.each([
      ['before the check-in hour', '2027-06-10T08:00:00Z'],
      ['after the check-in hour', '2027-06-10T20:00:00Z'],
      ['until Lisbon midnight', '2027-06-10T22:59:00Z'],
    ])('starts on the check-in day, %s', async (_name, now) => {
      const b = await booking()
      expect((await run(b.id, at(now))).sent).toBe(1)
    })

    it.each([
      ['just after Lisbon midnight', '2027-06-10T23:00:00Z'],
      ['days into the stay', '2027-06-12T09:00:00Z'],
    ])('starts nothing, no email and no alert, %s (stays already under way)', async (_name, now) => {
      const b = await booking()
      expect(await run(b.id, at(now))).toEqual({ sent: 0, failed: 0, missing: 0 })
      await m.db.property.update({ where: { id: propertyId }, data: { accessCode: null, accessInstructions: null } })
      expect(await run(b.id, at(now))).toEqual({ sent: 0, failed: 0, missing: 0 })
      expect(send).not.toHaveBeenCalled()
      expect(await rows(b.id)).toEqual([])
    })

    it('keeps retrying an automatic send that started before the check-in day ended', async () => {
      const b = await booking()
      send.mockImplementationOnce(rejected(500, 'internal_server_error'))
      expect((await run(b.id, at('2027-06-10T20:00:00Z'))).failed).toBe(1)
      expect((await run(b.id, at('2027-06-11T09:00:00Z'))).sent).toBe(1)
    })

    it('retries an unverified domain every six hours for as long as the stay lasts, then delivers', async () => {
      const b = await booking()
      send.mockImplementation(rejected(403, 'validation_error'))
      for (let i = 0; i < 9; i++) await run(b.id, later(i * 7 * HOUR))
      expect((await rows(b.id))[0]).toMatchObject({ status: 'FAILED', attempts: 0 })
      send.mockImplementation(ok)
      expect((await run(b.id, later(63 * HOUR))).sent).toBe(1)
    })

    it.each([
      ['spring forward', '2027-03-28', '2027-03-30', '2027-03-27T14:00:00Z'],
      ['autumn back', '2027-10-31', '2027-11-02', '2027-10-30T15:00:00Z'],
    ])('counts the hours from the Lisbon check-in instant across %s', async (_name, checkIn, checkOut, due) => {
      const b = await booking({ checkIn: at(`${checkIn}T00:00:00Z`), checkOut: at(`${checkOut}T00:00:00Z`) })
      expect((await run(b.id, later(-MINUTE, at(due)))).sent).toBe(0)
      expect((await run(b.id, at(due))).sent).toBe(1)
    })

    it.each([
      ['cancelled', { status: 'CANCELLED' }, DUE],
      ['refunded', { paymentStatus: 'REFUNDED' }, DUE],
      ['unpaid', { paymentStatus: 'UNPAID' }, DUE],
      ['pending', { status: 'PENDING', paymentStatus: 'UNPAID' }, DUE],
      ['past', {}, at('2027-06-14T10:00:00Z')],
    ])('sends nothing for a %s booking', async (_name, data, now) => {
      const b = await booking(data)
      expect(await run(b.id, now)).toEqual({ sent: 0, failed: 0, missing: 0 })
      expect(send).not.toHaveBeenCalled()
      expect(await rows(b.id)).toEqual([])
    })

    it('leaves sending to the host when the automatic switch is off', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: { accessAutoSend: false } })
      const b = await booking()
      expect((await run(b.id)).sent).toBe(0)
      expect(send).not.toHaveBeenCalled()
    })

    it('sends nothing when the booking is cancelled between the claim and the send', async () => {
      const b = await booking()
      const original = m.db.$transaction.bind(m.db) as (fn: unknown) => Promise<unknown>
      jest.spyOn(m.db, '$transaction').mockImplementationOnce((async (fn: unknown) => {
        const claimed = await original(fn)
        await m.db.booking.update({ where: { id: b.id }, data: { status: 'CANCELLED' } })
        return claimed
      }) as never)

      expect(await run(b.id)).toEqual({ sent: 0, failed: 0, missing: 0 })
      expect(send).not.toHaveBeenCalled()
      expect(await rows(b.id)).toEqual([])
    })

    it('never sends before the hours the host chose', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: { accessSendHoursBefore: 2 } })
      const b = await booking()
      expect((await run(b.id, at('2027-06-10T08:00:00Z'))).sent).toBe(0)
      expect((await run(b.id, at('2027-06-10T11:59:00Z'))).sent).toBe(0)
      expect(send).not.toHaveBeenCalled()
      expect((await run(b.id, at('2027-06-10T12:00:00Z'))).sent).toBe(1)
    })
  })

  describe('missing access data', () => {
    const alerts = (bookingId: string) =>
      m.db.notification.findMany({ where: { userId: ownerId, data: { path: ['bookingId'], equals: bookingId } } })

    it('sends nothing to the guest, alerts the property owner once, then sends when the data is loaded', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: { accessCode: null, accessInstructions: null } })
      const b = await booking()

      expect(await run(b.id)).toEqual({ sent: 0, failed: 0, missing: 1 })
      await Promise.all([run(b.id, later(HOUR)), run(b.id, later(HOUR))])

      expect(calls().map(([p]) => p.to)).toEqual([`host@${mockRun}.test`])
      expect(await alerts(b.id)).toHaveLength(1)

      await m.db.property.update({ where: { id: propertyId }, data: ACCESS })
      expect((await run(b.id, later(2 * HOUR))).sent).toBe(1)
      expect(calls()[1][0].to).toBe(b.guestEmail)
    })
  })

  describe('missing access data after the check-in day', () => {
    const noData = { accessCode: null, accessInstructions: null }

    it('still sends once the data is loaded late, when the alert had been raised', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: noData })
      const b = await booking()
      expect((await run(b.id)).missing).toBe(1)
      await m.db.property.update({ where: { id: propertyId }, data: ACCESS })
      expect((await run(b.id, at('2027-06-12T09:00:00Z'))).sent).toBe(1)
    })

    it('tells the owner in the app once while the sender is not configured', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: noData })
      const b = await booking()
      send.mockImplementation(rejected(403, 'validation_error'))
      for (let i = 0; i < 3; i++) await run(b.id, later(i * 7 * HOUR))
      expect(send).toHaveBeenCalledTimes(3)
      expect(
        await m.db.notification.count({ where: { userId: ownerId, data: { path: ['bookingId'], equals: b.id } } }),
      ).toBe(1)
    })
  })

  describe('codes on the page of an unpaid booking', () => {
    const released = async (id: string, now = DUE) => (await m.guest.findGuestStayAccess(id, now))?.release.released

    it('come only from a send by the host, never from an automatic one', async () => {
      const b = await booking()
      await run(b.id)
      await m.db.booking.update({ where: { id: b.id }, data: { paymentStatus: 'UNPAID' } })
      expect(await released(b.id)).toBe(false)
      await manual(b.id, later(HOUR), true)
      expect(await released(b.id, later(HOUR))).toBe(true)
    })
  })

  describe('failures', () => {
    it.each([
      [403, 'validation_error', 'SENDER_NOT_VERIFIED'],
      [429, 'rate_limit_exceeded', 'RATE_LIMITED'],
      [null, 'application_error', 'UNREACHABLE'],
      [422, 'validation_error', 'REJECTED'],
      [500, 'internal_server_error', 'PROVIDER_ERROR'],
      [401, 'missing_api_key', 'NOT_CONFIGURED'],
    ])('records Resend %s %s as FAILED %s, never as sent', async (status, name, reason) => {
      send.mockImplementation(rejected(status, name))
      const b = await booking()
      expect(await run(b.id)).toEqual({ sent: 0, failed: 1, missing: 0 })
      const [row] = await rows(b.id)
      expect(row).toMatchObject({ status: 'FAILED', failureReason: reason, sentAt: null })
      expect(JSON.stringify(row)).not.toMatch(/secret\.test|provider text/)
    })

    it('retries with backoff and gives up after five attempts', async () => {
      send.mockImplementation(rejected(429, 'rate_limit_exceeded'))
      const b = await booking()
      await run(b.id)
      await run(b.id, later(MINUTE))
      expect(send).toHaveBeenCalledTimes(1)

      let now = DUE
      for (let i = 0; i < 8; i++) {
        now = later(7 * HOUR, now)
        await run(b.id, now)
      }
      expect(send).toHaveBeenCalledTimes(5)
      expect(await rows(b.id)).toMatchObject([{ status: 'FAILED', attempts: 5 }])
    })

    it('records the success of a later retry', async () => {
      send.mockImplementationOnce(rejected(429, 'rate_limit_exceeded'))
      const b = await booking()
      await run(b.id)
      expect((await run(b.id, later(HOUR))).sent).toBe(1)
      expect(await rows(b.id)).toMatchObject([{ status: 'SENT', attempts: 2, failureReason: null }])
    })

    it('recovers a claim left PENDING by a crash, with the same idempotency key', async () => {
      const b = await booking()
      await run(b.id)
      const [row] = await rows(b.id)
      await m.db.bookingMessage.update({
        where: { id: row.id },
        data: { status: 'PENDING', sentAt: null, updatedAt: DUE },
      })

      expect((await run(b.id, later(2 * MINUTE))).sent).toBe(0)
      expect((await run(b.id, later(6 * MINUTE))).sent).toBe(1)

      expect(calls()[1][1].idempotencyKey).toBe(calls()[0][1].idempotencyKey)
      expect(await rows(b.id)).toMatchObject([{ status: 'SENT', attempts: 2 }])
    })

    it('counts a key Resend already accepted as sent', async () => {
      send.mockImplementation(rejected(409, 'invalid_idempotent_request'))
      const b = await booking()
      expect((await run(b.id)).sent).toBe(1)
      expect(await rows(b.id)).toMatchObject([{ status: 'SENT' }])
    })
  })

  describe('manual send', () => {
    it('sends, can be repeated, is protected against a double click and stops the automatic one', async () => {
      const b = await booking()
      const early = later(-48 * HOUR)
      const both = await Promise.all([manual(b.id, early), manual(b.id, early)])
      expect(both.map((r) => r.ok).sort()).toEqual([false, true])
      expect(await manual(b.id, later(10_000, early))).toEqual({ ok: false, code: 'JUST_SENT' })
      expect(send).toHaveBeenCalledTimes(1)

      expect((await manual(b.id, later(5 * MINUTE, early))).ok).toBe(true)
      expect((await run(b.id)).sent).toBe(0)

      expect(send).toHaveBeenCalledTimes(2)
      expect(calls()[0][1].idempotencyKey).not.toBe(calls()[1][1].idempotencyKey)
      expect(await rows(b.id)).toMatchObject([
        { trigger: 'MANUAL', status: 'SENT' },
        { trigger: 'MANUAL', status: 'SENT' },
      ])
    })

    it.each([
      ['CANCELLED', { status: 'CANCELLED' }, DUE],
      ['REFUNDED', { paymentStatus: 'REFUNDED' }, DUE],
      ['PENDING', { status: 'PENDING', paymentStatus: 'UNPAID' }, DUE],
      ['PAST', {}, at('2027-06-15T10:00:00Z')],
    ])('refuses with %s', async (code, data, now) => {
      const b = await booking(data)
      expect(await manual(b.id, now, true)).toEqual({ ok: false, code })
      expect(send).not.toHaveBeenCalled()
      expect(await rows(b.id)).toEqual([])
    })

    it('refuses when no way in is loaded', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: { accessCode: null, accessInstructions: '  ' } })
      const b = await booking()
      expect(await manual(b.id)).toEqual({ ok: false, code: 'MISSING_DATA' })
      expect(send).not.toHaveBeenCalled()
    })

    it('needs a confirmation for an unpaid booking, and then releases the codes on the page', async () => {
      const b = await booking({ paymentStatus: 'UNPAID' })
      const early = later(-48 * HOUR)
      expect(await manual(b.id, early)).toEqual({ ok: false, code: 'UNPAID_CONFIRM_REQUIRED' })
      expect(send).not.toHaveBeenCalled()

      expect((await manual(b.id, early, true)).ok).toBe(true)
      expect((await m.guest.findGuestStayAccess(b.id, early))?.access?.accessCode).toBe('4321#')
    })

    it('reports a rejected send and releases nothing', async () => {
      send.mockImplementation(rejected(403, 'validation_error'))
      const b = await booking()
      const early = later(-48 * HOUR)
      expect(await manual(b.id, early)).toEqual({ ok: false, code: 'SEND_FAILED', reason: 'SENDER_NOT_VERIFIED' })
      expect((await m.guest.findGuestStayAccess(b.id, early))?.access).toBeNull()
      expect(await rows(b.id)).toMatchObject([{ trigger: 'MANUAL', status: 'FAILED' }])

      send.mockImplementation(ok)
      expect((await manual(b.id, later(1000, early))).ok).toBe(true)
    })
  })

  describe('reminder and review', () => {
    const DAY_BEFORE = at('2027-06-09T08:00:00Z')

    it('sends the reminder once across concurrent runs when the host sends the details', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: { accessAutoSend: false } })
      const b = await booking()
      const results = await Promise.all([1, 2, 3, 4].map(() => m.service.sendGuestReminder(b.id, DAY_BEFORE)))
      expect(results.filter((r) => r === 'sent')).toHaveLength(1)
      expect(send).toHaveBeenCalledTimes(1)
      expect(await rows(b.id)).toMatchObject([{ kind: 'CHECK_IN_REMINDER', status: 'SENT' }])
    })

    it('sends no reminder when the access email is the message for this arrival', async () => {
      const b = await booking()
      expect(await m.service.sendGuestReminder(b.id, DAY_BEFORE)).toBe('skipped')
      await m.db.property.update({ where: { id: propertyId }, data: { accessAutoSend: false } })
      await manual(b.id, DAY_BEFORE)
      expect(await m.service.sendGuestReminder(b.id, DAY_BEFORE)).toBe('skipped')
      expect(send).toHaveBeenCalledTimes(1)
    })

    it('invites to review once, and records a rejection as FAILED', async () => {
      const b = await booking({ status: 'COMPLETED' })
      send.mockImplementationOnce(rejected(500, 'internal_server_error'))
      expect(await m.service.sendReviewInvitation(b.id, at('2027-06-15T08:00:00Z'))).toBe('failed')
      const later15 = at('2027-06-15T09:00:00Z')
      await Promise.all([1, 2, 3].map(() => m.service.sendReviewInvitation(b.id, later15)))
      expect(await m.service.sendReviewInvitation(b.id, later15)).toBe('skipped')
      expect(send).toHaveBeenCalledTimes(2)
      expect(await rows(b.id)).toMatchObject([{ kind: 'REVIEW_INVITATION', status: 'SENT', attempts: 2 }])
    })
  })

  describe('reminder and review not sent by their daily run', () => {
    const EVE = at('2027-06-09T08:00:00Z')
    const retry = (id: string, now: Date) => m.service.retryGuestEmails({ bookingIds: [id], now })

    it('delivers a queued reminder on the eve only', async () => {
      await m.db.property.update({ where: { id: propertyId }, data: { accessAutoSend: false } })
      const b = await booking()
      const late = await booking()
      await m.service.queueGuestEmail(b.id, 'CHECK_IN_REMINDER', EVE)
      await m.service.queueGuestEmail(late.id, 'CHECK_IN_REMINDER', EVE)

      expect(await retry(b.id, at('2027-06-09T12:00:00Z'))).toEqual({ sent: 1, failed: 0 })
      expect(await retry(b.id, at('2027-06-09T13:00:00Z'))).toEqual({ sent: 0, failed: 0 })
      expect(await retry(late.id, at('2027-06-10T08:00:00Z'))).toEqual({ sent: 0, failed: 0 })
      expect(send).toHaveBeenCalledTimes(1)
    })

    it('queues nothing for a reminder the access email already covers', async () => {
      const b = await booking()
      await m.service.queueGuestEmail(b.id, 'CHECK_IN_REMINDER', EVE)
      expect(await rows(b.id)).toEqual([])
    })

    it('delivers a queued review invitation within a week of check-out, not later', async () => {
      const b = await booking({ status: 'COMPLETED' })
      const old = await booking({ status: 'COMPLETED' })
      const unqueued = await booking({ status: 'COMPLETED' })
      const after = at('2027-06-15T08:00:00Z')
      await m.service.queueGuestEmail(b.id, 'REVIEW_INVITATION', after)
      await m.service.queueGuestEmail(old.id, 'REVIEW_INVITATION', after)

      expect(await retry(b.id, at('2027-06-18T08:00:00Z'))).toEqual({ sent: 1, failed: 0 })
      expect(await retry(old.id, at('2027-06-25T08:00:00Z'))).toEqual({ sent: 0, failed: 0 })
      // Without a record the invitation is never owed: the old code may have sent it
      expect(await retry(unqueued.id, after)).toEqual({ sent: 0, failed: 0 })
      expect(send).toHaveBeenCalledTimes(1)
    })
  })

  describe('host recipient', () => {
    const emailBooking = async () => {
      const b = await booking()
      return m.db.booking.findUniqueOrThrow({ where: { id: b.id }, select: m.emails.EMAIL_BOOKING_SELECT })
    }

    it('is the owner of the property, not the environment address', async () => {
      process.env.OWNER_EMAIL = 'fallback@x.pt'
      await m.emails.sendNewBookingNotificationToOwner(await emailBooking())
      expect(calls()[0][0].to).toBe(`host@${mockRun}.test`)
    })
  })
})
