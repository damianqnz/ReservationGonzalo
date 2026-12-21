import {
  assertBookingsOpen,
  getMaintenanceMode,
  setMaintenanceMode,
  getOwnerProfile,
  updateOwnerProfile,
  getNotificationPrefs,
  updateNotificationPrefs,
  MaintenanceModeError,
  DEFAULT_NOTIFICATION_PREFS,
} from '../settingsService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    siteSetting: { findUnique: jest.fn(), upsert: jest.fn() },
    user: { findUnique: jest.fn(), update: jest.fn() },
  },
}))

const mockDb = db as unknown as {
  siteSetting: { findUnique: jest.Mock; upsert: jest.Mock }
  user: { findUnique: jest.Mock; update: jest.Mock }
}

beforeEach(() => jest.resetAllMocks())

describe('maintenance mode', () => {
  it('is off when nothing is stored', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue(null)
    expect(await getMaintenanceMode()).toBe(false)
    expect(mockDb.siteSetting.findUnique).toHaveBeenCalledWith({ where: { key: 'maintenance' } })
  })

  it('reads the stored state', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue({ key: 'maintenance', value: { enabled: true } })
    expect(await getMaintenanceMode()).toBe(true)
  })

  it('treats a malformed stored value as off', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue({ key: 'maintenance', value: 'garbage' })
    expect(await getMaintenanceMode()).toBe(false)
  })

  it('persists the flag with the acting user', async () => {
    mockDb.siteSetting.upsert.mockResolvedValue({})
    expect(await setMaintenanceMode(true, 'u1')).toBe(true)
    expect(mockDb.siteSetting.upsert).toHaveBeenCalledWith({
      where: { key: 'maintenance' },
      create: { key: 'maintenance', value: { enabled: true }, updatedById: 'u1' },
      update: { value: { enabled: true }, updatedById: 'u1' },
    })
  })

  it('assertBookingsOpen resolves while maintenance is off', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue({ value: { enabled: false } })
    await expect(assertBookingsOpen()).resolves.toBeUndefined()
  })

  it('assertBookingsOpen throws MaintenanceModeError while on', async () => {
    mockDb.siteSetting.findUnique.mockResolvedValue({ value: { enabled: true } })
    const err = await assertBookingsOpen().catch((e: unknown) => e)
    expect(err).toBeInstanceOf(MaintenanceModeError)
    expect((err as Error).message).toMatch(/maintenance/i)
  })
})

describe('owner profile', () => {
  it('returns name and email', async () => {
    mockDb.user.findUnique.mockResolvedValue({ name: 'Ana', email: 'a@x.pt' })
    expect(await getOwnerProfile('u1')).toEqual({ name: 'Ana', email: 'a@x.pt' })
  })

  it('updates only the name, trimmed', async () => {
    mockDb.user.update.mockResolvedValue({ name: 'Ana B', email: 'a@x.pt' })
    const out = await updateOwnerProfile('u1', { name: '  Ana B  ' })
    expect(mockDb.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { name: 'Ana B' },
      select: { name: true, email: true },
    })
    expect(out).toEqual({ name: 'Ana B', email: 'a@x.pt' })
  })
})

describe('notification prefs', () => {
  it('defaults to everything on when nothing is stored', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: null })
    expect(await getNotificationPrefs('u1')).toEqual(DEFAULT_NOTIFICATION_PREFS)
    expect(DEFAULT_NOTIFICATION_PREFS).toEqual({
      email: true,
      newBookings: true,
      payments: true,
      cancellations: true,
      checkInReminders: true,
      newReviews: true,
      systemAlerts: true,
    })
  })

  it('fills missing keys with defaults and keeps stored ones', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { payments: false } })
    expect(await getNotificationPrefs('u1')).toEqual({ ...DEFAULT_NOTIFICATION_PREFS, payments: false })
  })

  it('falls back to defaults for malformed stored data', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { payments: 'nope' } })
    expect(await getNotificationPrefs('u1')).toEqual(DEFAULT_NOTIFICATION_PREFS)
  })

  it('merges a patch over the stored prefs and persists the full object', async () => {
    mockDb.user.findUnique.mockResolvedValue({ notificationPrefs: { newReviews: false } })
    mockDb.user.update.mockResolvedValue({})
    const out = await updateNotificationPrefs('u1', { email: false })
    const expected = { ...DEFAULT_NOTIFICATION_PREFS, newReviews: false, email: false }
    expect(out).toEqual(expected)
    expect(mockDb.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { notificationPrefs: expected },
    })
  })
})
