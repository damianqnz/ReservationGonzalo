import { NotificationType } from '@/generated/prisma/client'
import {
  createNotification,
  listNotifications,
  notifyAllOwnerAdmins,
  shouldEmailBookingOwner,
} from '../notificationService'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    booking: { findUnique: jest.fn() },
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    notification: { create: jest.fn(), createMany: jest.fn(), findMany: jest.fn(), count: jest.fn() },
    $transaction: jest.fn(),
  },
}))

const mockDb = db as unknown as {
  property: { findUnique: jest.Mock }
  booking: { findUnique: jest.Mock }
  user: { findUnique: jest.Mock; findMany: jest.Mock }
  notification: { create: jest.Mock; createMany: jest.Mock; findMany: jest.Mock; count: jest.Mock }
  $transaction: jest.Mock
}

const payload = {
  type: NotificationType.BOOKING_CONFIRMED,
  title: 'T',
  message: 'M',
  data: { bookingId: 'b1' },
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('createNotification recipient (S20)', () => {
  it("notifies the booking's property owner, not the first OWNER", async () => {
    mockDb.booking.findUnique.mockResolvedValue({ property: { ownerId: 'owner-2' } })
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: null })
    mockDb.notification.create.mockResolvedValue({ id: 'n1' })

    await createNotification(payload)

    expect(mockDb.user.findMany).not.toHaveBeenCalled()
    expect(mockDb.notification.create).toHaveBeenCalledTimes(1)
    expect(mockDb.notification.create.mock.calls[0][0].data.userId).toBe('owner-2')
  })

  it('resolves the owner from propertyId when given', async () => {
    mockDb.property.findUnique.mockResolvedValue({ ownerId: 'owner-9' })
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: null })
    mockDb.notification.create.mockResolvedValue({ id: 'n1' })

    await createNotification({ ...payload, data: undefined, propertyId: 'p1' })

    expect(mockDb.notification.create.mock.calls[0][0].data.userId).toBe('owner-9')
  })

  it('rejects when no owner can be resolved and creates nothing', async () => {
    mockDb.booking.findUnique.mockResolvedValue(null)
    await expect(createNotification(payload)).rejects.toThrow(/recipient/i)
    expect(mockDb.notification.create).not.toHaveBeenCalled()
  })

  it('uses the transaction client it is given instead of the global db', async () => {
    const tx = {
      property: { findUnique: jest.fn() },
      booking: { findUnique: jest.fn().mockResolvedValue({ property: { ownerId: 'owner-3' } }) },
      user: { findUnique: jest.fn().mockResolvedValue({ notificationPrefs: null }) },
      notification: { create: jest.fn().mockResolvedValue({ id: 'n1' }) },
    }

    await createNotification(payload, tx as never)

    expect(tx.notification.create).toHaveBeenCalledTimes(1)
    expect(tx.notification.create.mock.calls[0][0].data.userId).toBe('owner-3')
    expect(mockDb.notification.create).not.toHaveBeenCalled()
    expect(mockDb.booking.findUnique).not.toHaveBeenCalled()
  })
})

describe('createNotification honours notificationPrefs (S13)', () => {
  beforeEach(() => {
    mockDb.booking.findUnique.mockResolvedValue({ property: { ownerId: 'o1' } })
  })

  it('skips the in-app notification when the owner disabled that type', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { newBookings: false } })
    const out = await createNotification({ ...payload, type: NotificationType.NEW_BOOKING })
    expect(out).toBeNull()
    expect(mockDb.notification.create).not.toHaveBeenCalled()
  })

  it('maps BOOKING_CONFIRMED to newBookings, PAYMENT_RECEIVED to payments', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { payments: false } })
    mockDb.notification.create.mockResolvedValue({ id: 'n1' })
    expect(await createNotification({ ...payload, type: NotificationType.PAYMENT_RECEIVED })).toBeNull()
    expect(await createNotification({ ...payload, type: NotificationType.BOOKING_CONFIRMED })).toEqual({ id: 'n1' })
  })

  it('creates the notification when the toggle is on', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { newReviews: true } })
    mockDb.notification.create.mockResolvedValue({ id: 'n1' })
    expect(await createNotification({ ...payload, type: NotificationType.NEW_REVIEW })).toEqual({ id: 'n1' })
  })
})

describe('notifyAllOwnerAdmins honours systemAlerts', () => {
  it('only notifies users that did not disable system alerts', async () => {
    mockDb.user.findMany.mockResolvedValue([
      { id: 'a', notificationPrefs: null },
      { id: 'b', notificationPrefs: { systemAlerts: false } },
    ])
    mockDb.notification.createMany.mockResolvedValue({ count: 1 })

    await notifyAllOwnerAdmins({ type: NotificationType.SYSTEM, title: 't', message: 'm' })

    const rows = mockDb.notification.createMany.mock.calls[0][0].data as { userId: string }[]
    expect(rows.map((r) => r.userId)).toEqual(['a'])
  })

  it('creates nothing when everyone opted out', async () => {
    mockDb.user.findMany.mockResolvedValue([{ id: 'b', notificationPrefs: { systemAlerts: false } }])
    await notifyAllOwnerAdmins({ type: NotificationType.SYSTEM, title: 't', message: 'm' })
    expect(mockDb.notification.createMany).not.toHaveBeenCalled()
  })
})

describe('shouldEmailBookingOwner', () => {
  beforeEach(() => {
    mockDb.booking.findUnique.mockResolvedValue({ property: { ownerId: 'o1' } })
  })

  it('is false when the email toggle is off', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { email: false } })
    expect(await shouldEmailBookingOwner('b1', NotificationType.NEW_BOOKING)).toBe(false)
  })

  it('is false when the type toggle is off even with email on', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { checkInReminders: false } })
    expect(await shouldEmailBookingOwner('b1', NotificationType.CHECK_IN_REMINDER)).toBe(false)
  })

  it('is true with defaults', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: null })
    expect(await shouldEmailBookingOwner('b1', NotificationType.NEW_BOOKING)).toBe(true)
  })

  it('fails closed (false + logError) when the booking has no resolvable owner', async () => {
    mockDb.booking.findUnique.mockResolvedValue(null)
    expect(await shouldEmailBookingOwner('b1', NotificationType.NEW_BOOKING)).toBe(false)
    expect(logError).toHaveBeenCalledWith(
      'notificationService',
      expect.any(Error),
      { bookingId: 'b1', type: NotificationType.NEW_BOOKING },
    )
    expect(mockDb.user.findUnique).not.toHaveBeenCalled()
  })

  it('fails closed (false + logError) when the owner lookup throws', async () => {
    const boom = new Error('db down')
    mockDb.booking.findUnique.mockRejectedValue(boom)
    expect(await shouldEmailBookingOwner('b1', NotificationType.CHECK_IN_REMINDER)).toBe(false)
    expect(logError).toHaveBeenCalledWith('notificationService', boom, {
      bookingId: 'b1',
      type: NotificationType.CHECK_IN_REMINDER,
    })
  })

  it('fails closed (false + logError) when the prefs lookup throws', async () => {
    const boom = new Error('prefs down')
    mockDb.user.findUnique.mockRejectedValue(boom)
    expect(await shouldEmailBookingOwner('b1', NotificationType.NEW_BOOKING)).toBe(false)
    expect(logError).toHaveBeenCalledWith('notificationService', boom, {
      bookingId: 'b1',
      type: NotificationType.NEW_BOOKING,
    })
  })

  it('does not log when the owner resolves and allows the email', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: null })
    expect(await shouldEmailBookingOwner('b1', NotificationType.NEW_BOOKING)).toBe(true)
    expect(logError).not.toHaveBeenCalled()
  })
})

describe('listNotifications pagination (S26)', () => {
  beforeEach(() => {
    mockDb.$transaction.mockImplementation(async (queries: Promise<unknown>[]) => Promise.all(queries))
    mockDb.notification.findMany.mockResolvedValue([{ id: 'n21' }, { id: 'n22' }])
    mockDb.notification.count.mockResolvedValueOnce(7).mockResolvedValueOnce(50)
  })

  it('reads one page with skip/take and returns the unread and overall counts', async () => {
    const res = await listNotifications('u1', { skip: 20, take: 2 })

    expect(mockDb.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1' }, skip: 20, take: 2, orderBy: { createdAt: 'desc' } }),
    )
    expect(res).toEqual({ items: [{ id: 'n21' }, { id: 'n22' }], unreadCount: 7, total: 50 })
  })

  it('defaults to the first 20', async () => {
    await listNotifications('u1')
    expect(mockDb.notification.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 20 }))
  })
})
