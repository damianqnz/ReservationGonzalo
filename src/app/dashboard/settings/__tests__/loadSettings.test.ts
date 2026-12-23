import { loadSettingsState } from '../loadSettings'
import { getMaintenanceMode, getNotificationPrefs, DEFAULT_NOTIFICATION_PREFS } from '@/domains/settings/services/settingsService'
import { logError } from '@/shared/lib/logger'

jest.mock('@/domains/settings/services/settingsService', () => ({
  getMaintenanceMode: jest.fn(),
  getNotificationPrefs: jest.fn(),
  DEFAULT_NOTIFICATION_PREFS: { email: true },
}))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const mockMaintenance = getMaintenanceMode as jest.Mock
const mockPrefs = getNotificationPrefs as jest.Mock

beforeEach(() => jest.resetAllMocks())

describe('loadSettingsState (settings page read fallback)', () => {
  it('returns the stored state with no error flags when both reads succeed', async () => {
    mockMaintenance.mockResolvedValue(true)
    mockPrefs.mockResolvedValue({ email: false })
    expect(await loadSettingsState('u1')).toEqual({
      prefs: { email: false },
      maintenance: true,
      maintenanceFailed: false,
    })
    expect(mockPrefs).toHaveBeenCalledWith('u1')
    expect(logError).not.toHaveBeenCalled()
  })

  it('falls back to maintenance off + error flag and logs when the maintenance read fails', async () => {
    const boom = new Error('db down')
    mockMaintenance.mockRejectedValue(boom)
    mockPrefs.mockResolvedValue({ email: false })
    expect(await loadSettingsState('u1')).toEqual({
      prefs: { email: false },
      maintenance: false,
      maintenanceFailed: true,
    })
    expect(logError).toHaveBeenCalledWith('dashboard/settings', boom, expect.objectContaining({ userId: 'u1' }))
  })

  it('falls back to default prefs and logs when the prefs read fails', async () => {
    const boom = new Error('db down')
    mockMaintenance.mockResolvedValue(false)
    mockPrefs.mockRejectedValue(boom)
    const out = await loadSettingsState('u1')
    expect(out.prefs).toEqual(DEFAULT_NOTIFICATION_PREFS)
    expect(out.maintenance).toBe(false)
    expect(out.maintenanceFailed).toBe(false)
    expect(logError).toHaveBeenCalledWith('dashboard/settings', boom, expect.objectContaining({ userId: 'u1' }))
  })

  it('never throws when both reads fail', async () => {
    mockMaintenance.mockRejectedValue(new Error('a'))
    mockPrefs.mockRejectedValue(new Error('b'))
    await expect(loadSettingsState('u1')).resolves.toEqual({
      prefs: DEFAULT_NOTIFICATION_PREFS,
      maintenance: false,
      maintenanceFailed: true,
    })
    expect(logError).toHaveBeenCalledTimes(2)
  })
})
