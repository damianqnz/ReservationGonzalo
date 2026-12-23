import { NextRequest } from 'next/server'
import { GET as maintenanceGET, POST as maintenancePOST } from '../maintenance/route'
import { PATCH as profilePATCH } from '../profile/route'
import { GET as prefsGET, PATCH as prefsPATCH } from '../notifications/route'
import { auth } from '@/shared/lib/auth'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))

// Stateful stand-in so a write is observable through a later read.
type UserRow = { name: string | null; email: string; notificationPrefs: unknown }
const store: { settings: Record<string, unknown>; user: UserRow } = {
  settings: {},
  user: { name: 'Ana', email: 'ana@x.pt', notificationPrefs: null },
}

jest.mock('@/shared/lib/db', () => ({
  db: {
    siteSetting: {
      findUnique: jest.fn(async (args: { where: { key: string } }) =>
        args.where.key in store.settings
          ? { key: args.where.key, value: store.settings[args.where.key] }
          : null,
      ),
      upsert: jest.fn(async (args: { where: { key: string }; update: { value: unknown } }) => {
        store.settings[args.where.key] = args.update.value
        return {}
      }),
    },
    user: {
      findUnique: jest.fn(async () => ({ ...store.user })),
      update: jest.fn(async (args: { data: Partial<UserRow> }) => {
        Object.assign(store.user, args.data)
        return { name: store.user.name, email: store.user.email }
      }),
    },
    // Atomic JSONB merge used by updateNotificationPrefs: (strings, patchJson, userId)
    $queryRaw: jest.fn(async (_strings: string[], patchJson: string) => {
      const current = (store.user.notificationPrefs ?? {}) as Record<string, boolean>
      store.user.notificationPrefs = { ...current, ...JSON.parse(patchJson) }
      return [{ notificationPrefs: store.user.notificationPrefs }]
    }),
  },
}))

const mockAuth = auth as jest.Mock
const mockDb = db as unknown as {
  siteSetting: { upsert: jest.Mock }
  user: { update: jest.Mock }
  $queryRaw: jest.Mock
}

const owner = { user: { id: 'u1', role: 'OWNER' } }

function req(method: string, body?: unknown, raw?: string) {
  return new NextRequest('http://localhost/api/settings/x', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  store.settings = {}
  store.user = { name: 'Ana', email: 'ana@x.pt', notificationPrefs: null }
  mockAuth.mockResolvedValue(owner)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

describe('/api/settings/maintenance (S11)', () => {
  it('GET → 401 without a session', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await maintenanceGET()
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ data: null, error: 'Unauthorized.' })
  })

  it('GET → 403 for a GUEST', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'g', role: 'GUEST' } })
    const res = await maintenanceGET()
    expect(res.status).toBe(403)
  })

  it('GET → 200 { enabled: false } by default', async () => {
    const res = await maintenanceGET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { enabled: false }, error: null })
  })

  it('POST → 403 for a GUEST and persists nothing', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'g', role: 'GUEST' } })
    const res = await maintenancePOST(req('POST', { enabled: true }))
    expect(res.status).toBe(403)
    expect(mockDb.siteSetting.upsert).not.toHaveBeenCalled()
  })

  it('POST → 400 on invalid JSON and on a non-boolean flag, persisting nothing', async () => {
    const bad = await maintenancePOST(req('POST', undefined, '{nope'))
    expect(bad.status).toBe(400)
    const wrong = await maintenancePOST(req('POST', { enabled: 'yes' }))
    expect(wrong.status).toBe(400)
    const body = await wrong.json()
    expect(body.data).toBeNull()
    expect(typeof body.error).toBe('string')
    expect(mockDb.siteSetting.upsert).not.toHaveBeenCalled()
  })

  it('POST persists the flag and a later GET reads it back (OWNER)', async () => {
    const res = await maintenancePOST(req('POST', { enabled: true }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { enabled: true }, error: null })
    expect(mockDb.siteSetting.upsert).toHaveBeenCalledTimes(1)
    expect(await (await maintenanceGET()).json()).toEqual({ data: { enabled: true }, error: null })
  })

  it('ADMIN can switch it off again', async () => {
    store.settings.maintenance = { enabled: true }
    mockAuth.mockResolvedValue({ user: { id: 'a1', role: 'ADMIN' } })
    const res = await maintenancePOST(req('POST', { enabled: false }))
    expect(res.status).toBe(200)
    expect(store.settings.maintenance).toEqual({ enabled: false })
  })
})

describe('/api/settings/profile (S12)', () => {
  it('PATCH → 401 without a session', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await profilePATCH(req('PATCH', { name: 'X' }))).status).toBe(401)
    expect(mockDb.user.update).not.toHaveBeenCalled()
  })

  it.each([[''], ['   '], ['x'.repeat(101)]])('PATCH → 400 for name %p, DB unchanged', async (name) => {
    const res = await profilePATCH(req('PATCH', { name }))
    expect(res.status).toBe(400)
    expect(mockDb.user.update).not.toHaveBeenCalled()
    expect(store.user.name).toBe('Ana')
  })

  it('PATCH → 400 on invalid JSON', async () => {
    expect((await profilePATCH(req('PATCH', undefined, '{'))).status).toBe(400)
  })

  it('PATCH updates the name of the caller only and returns it', async () => {
    const res = await profilePATCH(req('PATCH', { name: ' Ana Maria ' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { name: 'Ana Maria', email: 'ana@x.pt' }, error: null })
    expect(mockDb.user.update.mock.calls[0][0].where).toEqual({ id: 'u1' })
  })

  it('PATCH ignores an attempt to change the email/role', async () => {
    const res = await profilePATCH(req('PATCH', { name: 'Ana', email: 'evil@x.pt', role: 'ADMIN' }))
    expect(res.status).toBe(200)
    expect(mockDb.user.update.mock.calls[0][0].data).toEqual({ name: 'Ana' })
  })
})

describe('/api/settings/notifications (S13)', () => {
  it('GET → 401 / 403 / defaults', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await prefsGET()).status).toBe(401)
    mockAuth.mockResolvedValue({ user: { id: 'g', role: 'GUEST' } })
    expect((await prefsGET()).status).toBe(403)
    mockAuth.mockResolvedValue(owner)
    const res = await prefsGET()
    expect(res.status).toBe(200)
    const { data } = await res.json()
    expect(data).toEqual({
      email: true,
      newBookings: true,
      payments: true,
      cancellations: true,
      checkInReminders: true,
      newReviews: true,
      systemAlerts: true,
    })
  })

  it('PATCH persists a partial update and GET returns it', async () => {
    const res = await prefsPATCH(req('PATCH', { email: false, payments: false }))
    expect(res.status).toBe(200)
    const after = (await (await prefsGET()).json()).data
    expect(after.email).toBe(false)
    expect(after.payments).toBe(false)
    expect(after.newBookings).toBe(true)
    expect(mockDb.$queryRaw).toHaveBeenCalledTimes(1)
    expect(mockDb.$queryRaw.mock.calls[0][2]).toBe('u1')
    expect(mockDb.user.update).not.toHaveBeenCalled()
  })

  it('two concurrent PATCHes of different toggles keep both', async () => {
    const [r1, r2] = await Promise.all([
      prefsPATCH(req('PATCH', { email: false })),
      prefsPATCH(req('PATCH', { newReviews: false })),
    ])
    expect([r1.status, r2.status]).toEqual([200, 200])
    const after = (await (await prefsGET()).json()).data
    expect(after.email).toBe(false)
    expect(after.newReviews).toBe(false)
  })

  it.each([[{ email: 'no' }], [{}], [{ unknownKey: true }]])('PATCH → 400 for %j, DB unchanged', async (body) => {
    const res = await prefsPATCH(req('PATCH', body))
    expect(res.status).toBe(400)
    expect(mockDb.user.update).not.toHaveBeenCalled()
    expect(mockDb.$queryRaw).not.toHaveBeenCalled()
    expect(store.user.notificationPrefs).toBeNull()
  })
})
