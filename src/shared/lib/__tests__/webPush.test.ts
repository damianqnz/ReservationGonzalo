import { NotificationType } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'

const sendNotification = jest.fn()
jest.mock('web-push', () => ({
  sendNotification: (...args: unknown[]) => sendNotification(...args),
  setVapidDetails: jest.fn(),
}))
jest.mock('@/shared/lib/db', () => ({
  db: { pushSubscription: { findMany: jest.fn(), delete: jest.fn() } },
}))

const mockDb = db as unknown as {
  pushSubscription: { findMany: jest.Mock; delete: jest.Mock }
}

type Push = typeof import('../webPush')
let sendPushToOwner: Push['sendPushToOwner']

beforeAll(async () => {
  // webPush reads the VAPID settings when it is first loaded
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'pub'
  process.env.VAPID_PRIVATE_KEY = 'priv'
  process.env.VAPID_EMAIL = 'mailto:x@y.pt'
  ;({ sendPushToOwner } = await import('../webPush'))
})

const payload = { title: 't', body: 'b', url: '/dashboard' }
const sub = (id: string, prefs: unknown) => ({
  id,
  endpoint: `https://push/${id}`,
  p256dh: 'k',
  auth: 'a',
  user: { notificationPrefs: prefs },
})
const sentEndpoints = () =>
  sendNotification.mock.calls.map(([subscription]) => (subscription as { endpoint: string }).endpoint)

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  sendNotification.mockResolvedValue({})
  mockDb.pushSubscription.delete.mockResolvedValue({})
})

describe('sendPushToOwner — recipient (T5-F2)', () => {
  it('targets only the given property owner, not every OWNER/ADMIN', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([sub('s1', {})])

    await sendPushToOwner(payload, { type: NotificationType.NEW_BOOKING, ownerId: 'owner-1' })

    expect(mockDb.pushSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'owner-1' } }),
    )
    expect(sentEndpoints()).toEqual(['https://push/s1'])
  })

  it('without an owner (system broadcast) goes to OWNER and ADMIN users', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([])

    await sendPushToOwner(payload, { type: NotificationType.SYSTEM })

    expect(mockDb.pushSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { user: { role: { in: ['OWNER', 'ADMIN'] } } } }),
    )
  })
})

describe('sendPushToOwner — notification prefs (T5-F2)', () => {
  it('sends nothing to a user who turned that notification type off', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([sub('s1', { newBookings: false })])

    await sendPushToOwner(payload, { type: NotificationType.NEW_BOOKING, ownerId: 'o1' })

    expect(sendNotification).not.toHaveBeenCalled()
  })

  it('still sends when only an unrelated toggle is off, and when prefs are missing (defaults on)', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([sub('s1', { payments: false }), sub('s2', null)])

    await sendPushToOwner(payload, { type: NotificationType.NEW_BOOKING, ownerId: 'o1' })

    expect(sentEndpoints()).toEqual(['https://push/s1', 'https://push/s2'])
  })

  it('on a broadcast skips only the users who opted out of the type', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([
      sub('s1', { systemAlerts: false }),
      sub('s2', { systemAlerts: true }),
    ])

    await sendPushToOwner(payload, { type: NotificationType.SYSTEM })

    expect(sentEndpoints()).toEqual(['https://push/s2'])
  })

  it('does not gate push on the email toggle', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([sub('s1', { email: false })])

    await sendPushToOwner(payload, { type: NotificationType.NEW_BOOKING, ownerId: 'o1' })

    expect(sentEndpoints()).toEqual(['https://push/s1'])
  })
})

describe('sendPushToOwner — delivery failures (preserved)', () => {
  it('deletes a subscription that is gone (410) and reports the failure without throwing', async () => {
    mockDb.pushSubscription.findMany.mockResolvedValue([sub('s1', {})])
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }))

    await expect(
      sendPushToOwner(payload, { type: NotificationType.NEW_BOOKING, ownerId: 'o1' }),
    ).resolves.toBeUndefined()

    expect(mockDb.pushSubscription.delete).toHaveBeenCalledWith({ where: { id: 's1' } })
    expect(console.error).toHaveBeenCalledTimes(1)
  })
})
