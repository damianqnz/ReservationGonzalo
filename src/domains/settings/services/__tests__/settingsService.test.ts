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
    $queryRaw: jest.fn(),
  },
}))

const mockDb = db as unknown as {
  siteSetting: { findUnique: jest.Mock; upsert: jest.Mock }
  user: { findUnique: jest.Mock; update: jest.Mock }
  $queryRaw: jest.Mock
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

  it('merges the patch in ONE atomic statement and returns the merged prefs with defaults', async () => {
    mockDb.$queryRaw.mockResolvedValue([{ notificationPrefs: { newReviews: false, email: false } }])
    const out = await updateNotificationPrefs('u1', { email: false })

    expect(out).toEqual({ ...DEFAULT_NOTIFICATION_PREFS, newReviews: false, email: false })
    expect(mockDb.$queryRaw).toHaveBeenCalledTimes(1)
    const [strings, ...params] = mockDb.$queryRaw.mock.calls[0] as [string[], ...unknown[]]
    const sql = strings.join('?')
    expect(sql).toMatch(/UPDATE "users"/)
    expect(sql).toMatch(/"notificationPrefs"/)
    expect(sql).toMatch(/\|\|/)
    expect(sql).toMatch(/::jsonb/)
    expect(sql).toMatch(/RETURNING/)
    expect(params).toEqual([JSON.stringify({ email: false }), 'u1'])
    // no read-modify-write
    expect(mockDb.user.findUnique).not.toHaveBeenCalled()
    expect(mockDb.user.update).not.toHaveBeenCalled()
  })

  it('sends only the defined keys of the patch', async () => {
    mockDb.$queryRaw.mockResolvedValue([{ notificationPrefs: { payments: false } }])
    await updateNotificationPrefs('u1', { payments: false, email: undefined })
    expect(mockDb.$queryRaw.mock.calls[0][1]).toBe(JSON.stringify({ payments: false }))
  })

  it('rejects when the user does not exist', async () => {
    mockDb.$queryRaw.mockResolvedValue([])
    await expect(updateNotificationPrefs('ghost', { email: false })).rejects.toThrow(/not found/i)
  })

  it('two interleaved partial updates keep both keys (merge is applied by the database)', async () => {
    // Emulates Postgres: each statement merges its patch into the row as it is *now*.
    let stored: Record<string, boolean> = {}
    mockDb.$queryRaw.mockImplementation(async (_s: string[], patchJson: string) => {
      stored = { ...stored, ...JSON.parse(patchJson) }
      return [{ notificationPrefs: { ...stored } }]
    })
    const [a, b] = await Promise.all([
      updateNotificationPrefs('u1', { email: false }),
      updateNotificationPrefs('u1', { payments: false }),
    ])
    expect(stored).toEqual({ email: false, payments: false })
    expect(a.email).toBe(false)
    expect(b.email).toBe(false)
    expect(b.payments).toBe(false)
  })
})
