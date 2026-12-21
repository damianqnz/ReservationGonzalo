import {
  notifUrl,
  parseNotificationsPayload,
  fetchNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '../notificationClient'

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

function respond(ok: boolean, status: number, body: unknown) {
  fetchMock.mockResolvedValue({ ok, status, json: async () => body })
}

describe('notifUrl (S24)', () => {
  it('sends NEW_REVIEW to the reviews page', () => {
    expect(notifUrl('NEW_REVIEW')).toBe('/dashboard/reviews')
  })
  it('keeps booking types on reservations and reminders on the calendar', () => {
    expect(notifUrl('NEW_BOOKING')).toBe('/dashboard/reservations')
    expect(notifUrl('PAYMENT_RECEIVED')).toBe('/dashboard/reservations')
    expect(notifUrl('CHECK_IN_REMINDER')).toBe('/dashboard/calendar')
    expect(notifUrl('SYSTEM')).toBe('/dashboard/notifications')
  })
})

describe('parseNotificationsPayload (S15)', () => {
  it('reads { data: { items, unreadCount } } with isRead', () => {
    const items = [{ id: '1', type: 'SYSTEM', title: 't', message: 'm', isRead: false, createdAt: 'x' }]
    expect(parseNotificationsPayload({ data: { items, unreadCount: 3 }, error: null })).toEqual({
      items,
      unreadCount: 3,
    })
  })
  it('throws on the old array shape', () => {
    expect(() => parseNotificationsPayload({ data: [], error: null })).toThrow()
  })
  it('throws with the API error message when data is null', () => {
    expect(() => parseNotificationsPayload({ data: null, error: 'Forbidden.' })).toThrow('Forbidden.')
  })
})

describe('fetchNotifications', () => {
  it('returns the parsed payload', async () => {
    respond(true, 200, { data: { items: [], unreadCount: 2 }, error: null })
    expect(await fetchNotifications(5)).toEqual({ items: [], unreadCount: 2 })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/notifications?limit=5')
  })
  it('throws when the response is not ok', async () => {
    respond(false, 500, { data: null, error: 'An unexpected error occurred.' })
    await expect(fetchNotifications(5)).rejects.toThrow('An unexpected error occurred.')
  })
})

describe('mark-read mutations check res.ok (S22 for notifications)', () => {
  it('markNotificationRead resolves on 200 and PATCHes the right URL', async () => {
    respond(true, 200, { data: {}, error: null })
    await expect(markNotificationRead('n1')).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/n1/read', { method: 'PATCH' })
  })
  it('markNotificationRead rejects on a failed response', async () => {
    respond(false, 403, { data: null, error: 'Forbidden.' })
    await expect(markNotificationRead('n1')).rejects.toThrow('Forbidden.')
  })
  it('markAllNotificationsRead rejects on a failed response', async () => {
    respond(false, 500, { data: null, error: 'x' })
    await expect(markAllNotificationsRead()).rejects.toThrow()
  })
  it('markAllNotificationsRead resolves on success', async () => {
    respond(true, 200, { data: { updated: 2 }, error: null })
    await expect(markAllNotificationsRead()).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith('/api/notifications/read-all', { method: 'PATCH' })
  })
})
