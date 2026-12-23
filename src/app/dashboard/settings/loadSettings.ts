import {
  DEFAULT_NOTIFICATION_PREFS,
  getMaintenanceMode,
  getNotificationPrefs,
  type NotificationPrefs,
} from '@/domains/settings/services/settingsService'
import { logError } from '@/shared/lib/logger'

export interface SettingsState {
  prefs: NotificationPrefs
  maintenance: boolean
  /** True when the maintenance flag could not be read: the page shows it off plus an error notice. */
  maintenanceFailed: boolean
}

/**
 * Reads the settings page state. A failing read must not 500 the page: it is logged and
 * replaced by a safe default (default prefs, maintenance shown off with an error notice).
 */
export async function loadSettingsState(userId: string): Promise<SettingsState> {
  const [prefsResult, maintenanceResult] = await Promise.allSettled([
    getNotificationPrefs(userId),
    getMaintenanceMode(),
  ])

  if (prefsResult.status === 'rejected') {
    logError('dashboard/settings', prefsResult.reason, { userId, read: 'notificationPrefs' })
  }
  if (maintenanceResult.status === 'rejected') {
    logError('dashboard/settings', maintenanceResult.reason, { userId, read: 'maintenance' })
  }

  return {
    prefs: prefsResult.status === 'fulfilled' ? prefsResult.value : DEFAULT_NOTIFICATION_PREFS,
    maintenance: maintenanceResult.status === 'fulfilled' ? maintenanceResult.value : false,
    maintenanceFailed: maintenanceResult.status === 'rejected',
  }
}
