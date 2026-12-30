import { NextRequest } from 'next/server'
import { NotificationType } from '@/generated/prisma/client'
import { GET } from '../route'
import { db } from '@/shared/lib/db'
import { sendCheckInReminderToOwner } from '@/domains/notification/services/emailService'
import {
  queueGuestEmail,
  retryGuestEmails,
  sendDueAccessDetails,
  sendDueConfirmations,
  sendGuestReminder,
  sendReviewInvitation,
} from '@/domains/notification/services/guestMessageService'
import { notifyAllOwnerAdmins } from '@/domains/notification/services/notificationService'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { cleanupExpiredRateLimits } from '@/shared/lib/rateLimiter'
import { releaseAbandonedHolds } from '@/domains/payment/services/paymentService'

jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: { findMany: jest.fn(), count: jest.fn(), aggregate: jest.fn() },
    $transaction: jest.fn(),
  },
}))
jest.mock('@/domains/notification/services/emailService', () => ({
  EMAIL_BOOKING_SELECT: { id: true },
  sendCheckInReminderToOwner: jest.fn(),
  sendCheckOutReminderToOwner: jest.fn(),
}))
jest.mock('@/domains/notification/services/guestMessageService', () => ({
  sendDueAccessDetails: jest.fn(),
  sendDueConfirmations: jest.fn(),
  queueGuestEmail: jest.fn(),
  retryGuestEmails: jest.fn(),
  sendGuestReminder: jest.fn(),
  sendReviewInvitation: jest.fn(),
}))
jest.mock('@/domains/notification/services/notificationService', () => ({ notifyAllOwnerAdmins: jest.fn() }))
jest.mock('@/shared/lib/webPush', () => ({ sendPushToOwner: jest.fn() }))
jest.mock('@/shared/lib/rateLimiter', () => ({ cleanupExpiredRateLimits: jest.fn() }))
jest.mock('@/domains/payment/services/paymentService', () => ({ releaseAbandonedHolds: jest.fn() }))

const mockDb = db as unknown as {
  booking: { findMany: jest.Mock; count: jest.Mock; aggregate: jest.Mock }
  $transaction: jest.Mock
}

function call(secret: string | null = 'cron-secret') {
  return GET(
    new NextRequest('http://localhost/api/cron/reminders', {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    }),
  )
}
const loggedScopes = () =>
  (console.error as jest.Mock).mock.calls.map(([line]) => (JSON.parse(line as string) as { scope: string }).scope)

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  process.env.CRON_SECRET = 'cron-secret'
  mockDb.booking.findMany.mockResolvedValue([])
  mockDb.$transaction.mockImplementation((queries: Promise<unknown>[]) => Promise.all(queries))
  ;(notifyAllOwnerAdmins as jest.Mock).mockResolvedValue(undefined)
  ;(sendPushToOwner as jest.Mock).mockResolvedValue(undefined)
  ;(cleanupExpiredRateLimits as jest.Mock).mockResolvedValue(0)
  ;(sendDueAccessDetails as jest.Mock).mockResolvedValue({ sent: 0, failed: 0, missing: 0 })
  ;(sendGuestReminder as jest.Mock).mockResolvedValue('sent')
  ;(sendReviewInvitation as jest.Mock).mockResolvedValue('sent')
  ;(sendDueConfirmations as jest.Mock).mockResolvedValue({ sent: 0, failed: 0 })
  ;(retryGuestEmails as jest.Mock).mockResolvedValue({ sent: 0, failed: 0 })
})
afterEach(() => jest.useRealTimers())

describe('GET /api/cron/reminders — auth (preserved)', () => {
  it('401 with a wrong secret, doing no work', async () => {
    const res = await call('nope')
    expect(res.status).toBe(401)
    expect(mockDb.booking.findMany).not.toHaveBeenCalled()
  })
})

describe('GET /api/cron/reminders — failures are logged (S30)', () => {
  it('logs a failed reminder with its scope and counts it as an error', async () => {
    mockDb.booking.findMany.mockResolvedValueOnce([{ id: 'b1' }])
    ;(sendGuestReminder as jest.Mock).mockResolvedValue('failed')
    ;(sendCheckInReminderToOwner as jest.Mock).mockResolvedValue({ success: true })

    const res = await call()

    expect(await res.json()).toEqual({ data: { processed: 1, errors: 1 }, error: null })
    expect(loggedScopes()).toEqual(['cron/reminders checkIn'])
  })

  it('logs a failure of the monthly summary notification/push instead of swallowing it', async () => {
    jest.useFakeTimers({ now: new Date('2026-03-01T10:00:00') })
    mockDb.booking.count.mockResolvedValue(0)
    mockDb.booking.aggregate.mockResolvedValue({ _sum: { totalPrice: 0, discountAmount: 0 } })
    ;(notifyAllOwnerAdmins as jest.Mock).mockRejectedValue(new Error('db down'))
    ;(sendPushToOwner as jest.Mock).mockRejectedValue(new Error('push down'))

    const res = await call()

    expect(res.status).toBe(200)
    expect(loggedScopes()).toEqual(['cron/reminders summary', 'cron/reminders summary'])
  })
})

describe('GET /api/cron/reminders — monthly summary', () => {
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-03-01T10:00:00') }))

  it('reports revenue net of discounts (total − discount) (T4b)', async () => {
    mockDb.booking.count.mockResolvedValue(2)
    mockDb.booking.aggregate.mockResolvedValue({ _sum: { totalPrice: 500, discountAmount: 100 } })

    await call()

    expect(notifyAllOwnerAdmins).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotificationType.SYSTEM,
        message: expect.stringContaining('€400 de receita'),
        data: expect.objectContaining({ totalBookings: 2, totalRevenue: 400 }),
      }),
    )
  })

  it('pushes the summary as a SYSTEM broadcast so each owner’s notificationPrefs apply (T5-F2)', async () => {
    mockDb.booking.count.mockResolvedValue(1)
    mockDb.booking.aggregate.mockResolvedValue({ _sum: { totalPrice: 100, discountAmount: null } })

    await call()

    expect(sendPushToOwner).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/dashboard/analytics' }),
      { type: NotificationType.SYSTEM },
    )
  })
})

describe('GET /api/cron/reminders — rate limit cleanup (T6)', () => {
  it('purges expired rate-limit buckets on every run', async () => {
    ;(cleanupExpiredRateLimits as jest.Mock).mockResolvedValue(7)

    const res = await call()

    expect(cleanupExpiredRateLimits).toHaveBeenCalledTimes(1)
    expect(res.status).toBe(200)
  })

  it('logs a cleanup failure but still runs the reminders and answers 200', async () => {
    ;(cleanupExpiredRateLimits as jest.Mock).mockRejectedValue(new Error('db down'))
    mockDb.booking.findMany.mockResolvedValueOnce([{ id: 'b1' }])
    ;(sendGuestReminder as jest.Mock).mockResolvedValue('sent')
    ;(sendCheckInReminderToOwner as jest.Mock).mockResolvedValue({ success: true })

    const res = await call()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { processed: 2, errors: 0 }, error: null })
    expect(loggedScopes()).toEqual(['cron/reminders rateLimitCleanup'])
  })

  it('does not purge anything for an unauthorised caller (preserved)', async () => {
    await call('nope')
    expect(cleanupExpiredRateLimits).not.toHaveBeenCalled()
  })
})

describe('GET /api/cron/reminders — daily backup of the hold sweep (S6)', () => {
  it('runs the sweep, and a sweep failure does not fail the reminders', async () => {
    ;(releaseAbandonedHolds as jest.Mock).mockRejectedValue(new Error('stripe down'))

    const res = await call()

    expect(releaseAbandonedHolds).toHaveBeenCalledTimes(1)
    expect(res.status).toBe(200)
    expect(loggedScopes()).toEqual(['cron/reminders holds'])
  })
})

describe('GET /api/cron/reminders — sweep budget counted from the request start', () => {
  const START = new Date('2026-03-10T08:00:00Z')
  const remindersTaking = (ms: number) => {
    jest.useFakeTimers({ now: START })
    ;(cleanupExpiredRateLimits as jest.Mock).mockImplementation(async () => jest.setSystemTime(START.getTime() + ms))
  }

  it('gives the sweep a deadline measured from the start of the request', async () => {
    remindersTaking(20_000)
    await call()
    expect(releaseAbandonedHolds).toHaveBeenCalledWith(expect.any(Date), START.getTime() + 40_000)
  })

  it('skips the sweep, and logs why, when too little time is left', async () => {
    remindersTaking(31_000)
    const res = await call()
    expect(res.status).toBe(200)
    expect(releaseAbandonedHolds).not.toHaveBeenCalled()
    expect(loggedScopes()).toEqual(['cron/reminders holds'])
  })
})

describe('GET /api/cron/reminders — a failing reminder step', () => {
  it('still runs the sweep and reports both errors', async () => {
    mockDb.booking.findMany.mockRejectedValue(new Error('db down'))
    ;(releaseAbandonedHolds as jest.Mock).mockRejectedValue(new Error('stripe down'))

    const res = await call()

    expect(releaseAbandonedHolds).toHaveBeenCalledTimes(1)
    expect(res.status).toBe(500)
    expect(loggedScopes()).toEqual(['cron/reminders', 'cron/reminders holds'])
  })
})

describe('GET /api/cron/reminders — guest messages', () => {
  it('backs up the access emails before the reminders', async () => {
    jest.useFakeTimers({ now: new Date('2027-06-09T08:00:00Z') })
    ;(sendDueAccessDetails as jest.Mock).mockResolvedValue({ sent: 2, failed: 1, missing: 0 })
    mockDb.booking.findMany.mockResolvedValueOnce([{ id: 'b1' }])
    ;(sendCheckInReminderToOwner as jest.Mock).mockResolvedValue({ success: true })
    ;(sendGuestReminder as jest.Mock).mockResolvedValue('skipped')

    const res = await call()

    expect(sendDueAccessDetails).toHaveBeenCalledWith({
      deadline: Date.parse('2027-06-09T08:00:25Z'),
    })
    expect((sendDueAccessDetails as jest.Mock).mock.invocationCallOrder[0]).toBeLessThan(
      (sendGuestReminder as jest.Mock).mock.invocationCallOrder[0],
    )
    expect(await res.json()).toEqual({ data: { processed: 3, errors: 1 }, error: null })
  })

  it('still sends the reminders when the access backup fails', async () => {
    ;(sendDueAccessDetails as jest.Mock).mockRejectedValue(new Error('db down'))
    mockDb.booking.findMany.mockResolvedValueOnce([{ id: 'b1' }])
    ;(sendCheckInReminderToOwner as jest.Mock).mockResolvedValue({ success: true })

    const res = await call()

    expect(res.status).toBe(200)
    expect(sendGuestReminder).toHaveBeenCalledWith('b1')
    expect(loggedScopes()).toEqual(['cron/reminders access'])
  })

  it.each([
    ['the night the clocks go forward', '2027-03-27T23:30:00Z', '2027-03-28'],
    ['just after Lisbon midnight in summer', '2027-06-09T23:30:00Z', '2027-06-11'],
    ['just before Lisbon midnight in winter', '2027-01-09T23:30:00Z', '2027-01-10'],
  ])('takes tomorrow from the Lisbon calendar: %s', async (_name, now, day) => {
    jest.useFakeTimers({ now: new Date(now) })
    await call()
    const start = new Date(`${day}T00:00:00Z`)
    expect(mockDb.booking.findMany.mock.calls[0][0].where.checkIn).toEqual({
      gte: start,
      lt: new Date(start.getTime() + 86_400_000),
    })
  })
})

describe('GET /api/cron/reminders — guest emails', () => {
  it('sends access details with no look-ahead, then retries confirmations and guest emails', async () => {
    await call()

    expect(sendDueAccessDetails).toHaveBeenCalledWith({ deadline: expect.any(Number) })
    expect(sendDueConfirmations).toHaveBeenCalledWith({ deadline: expect.any(Number) })
    expect(retryGuestEmails).toHaveBeenCalledWith({ deadline: expect.any(Number) })
  })

  it('records the reminders and reviews owed before any email, so a run cut short loses none', async () => {
    mockDb.booking.findMany
      .mockResolvedValueOnce([{ id: 'eve' }]) // check-in tomorrow
      .mockResolvedValueOnce([]) // check-out today
      .mockResolvedValueOnce([{ id: 'left' }]) // check-out yesterday
    // The run is cut while the first email is under way
    ;(sendDueAccessDetails as jest.Mock).mockReturnValue(new Promise(() => {}))

    void call()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(queueGuestEmail).toHaveBeenCalledWith('eve', 'CHECK_IN_REMINDER')
    expect(queueGuestEmail).toHaveBeenCalledWith('left', 'REVIEW_INVITATION')
    expect(sendGuestReminder).not.toHaveBeenCalled()
  })
})
