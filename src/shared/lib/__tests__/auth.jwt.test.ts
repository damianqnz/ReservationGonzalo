import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'

type JwtCb = (args: { token: Record<string, unknown>; user?: Record<string, unknown> }) => Promise<Record<string, unknown> | null>

let jwt: JwtCb

jest.mock('next-auth', () => ({
  __esModule: true,
  default: (config: { callbacks: { jwt: JwtCb } }) => {
    jwt = config.callbacks.jwt
    return { handlers: {}, auth: jest.fn(), signIn: jest.fn(), signOut: jest.fn() }
  },
}))
jest.mock('next-auth/providers/google', () => ({ __esModule: true, default: jest.fn(() => ({})) }))
jest.mock('next-auth/providers/credentials', () => ({ __esModule: true, default: jest.fn(() => ({})) }))
jest.mock('@auth/prisma-adapter', () => ({ PrismaAdapter: jest.fn(() => ({})) }))
jest.mock('bcryptjs', () => ({ compare: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))
jest.mock('@/shared/lib/db', () => ({ db: { user: { findUnique: jest.fn() } } }))

const findUnique = db.user.findUnique as unknown as jest.Mock
const MIN = 60_000

beforeAll(async () => {
  await import('@/shared/lib/auth')
})

beforeEach(() => {
  findUnique.mockReset()
  ;(logError as jest.Mock).mockReset()
  jest.useFakeTimers().setSystemTime(new Date('2026-12-21T12:00:00Z'))
})
afterEach(() => jest.useRealTimers())

describe('jwt callback role refresh (S18)', () => {
  it('stores the role from the user at sign-in without a DB read', async () => {
    const token = await jwt({ token: {}, user: { id: 'u1', role: 'OWNER', email: 'a@b.c' } })
    expect(token).toMatchObject({ id: 'u1', role: 'OWNER' })
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('does not re-read the role within the refresh window', async () => {
    const signedIn = await jwt({ token: {}, user: { id: 'u2', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 4 * MIN)
    const token = await jwt({ token: signedIn! })
    expect(findUnique).not.toHaveBeenCalled()
    expect(token?.role).toBe('OWNER')
  })

  it('re-reads the role after 5 minutes and picks up a demotion', async () => {
    const signedIn = await jwt({ token: {}, user: { id: 'u3', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 6 * MIN)
    findUnique.mockResolvedValue({ role: 'GUEST' })
    const token = await jwt({ token: signedIn! })
    expect(findUnique).toHaveBeenCalledTimes(1)
    expect(token?.role).toBe('GUEST')

    // and the new timestamp restarts the window
    await jwt({ token: token! })
    expect(findUnique).toHaveBeenCalledTimes(1)
  })

  it('ends the session when the user no longer exists', async () => {
    const signedIn = await jwt({ token: {}, user: { id: 'u4', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 6 * MIN)
    findUnique.mockResolvedValue(null)
    expect(await jwt({ token: signedIn! })).toBeNull()
  })

  it('keeps the current role if the refresh query fails', async () => {
    const signedIn = await jwt({ token: {}, user: { id: 'u5', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 6 * MIN)
    findUnique.mockRejectedValue(new Error('db down'))
    expect((await jwt({ token: signedIn! }))?.role).toBe('OWNER')
    expect(logError).toHaveBeenCalledWith('auth/jwt:role-refresh', expect.any(Error))
  })
})

describe('jwt callback role lookup sharing (L11 R4-3)', () => {
  const staleToken = (id: string, role = 'OWNER') => ({ id, role, email: 'a@b.c', roleCheckedAt: Date.now() - 6 * MIN })

  it('parallel requests of one user share a single lookup', async () => {
    let release!: (v: { role: string }) => void
    findUnique.mockReturnValue(new Promise((resolve) => { release = resolve }))
    const calls = [1, 2, 3].map(() => jwt({ token: staleToken('shared-1') }))
    release({ role: 'GUEST' })
    const tokens = await Promise.all(calls)
    expect(findUnique).toHaveBeenCalledTimes(1)
    expect(tokens.map((t) => t?.role)).toEqual(['GUEST', 'GUEST', 'GUEST'])
  })

  it('a second token of the same user within 15 s reuses the lookup; after 15 s it reads again', async () => {
    findUnique.mockResolvedValue({ role: 'GUEST' })
    await jwt({ token: staleToken('shared-2') })
    expect(findUnique).toHaveBeenCalledTimes(1)

    jest.setSystemTime(Date.now() + 10_000)
    const reused = await jwt({ token: { ...staleToken('shared-2'), roleCheckedAt: Date.now() - 6 * MIN } })
    expect(findUnique).toHaveBeenCalledTimes(1)
    expect(reused?.role).toBe('GUEST')

    jest.setSystemTime(Date.now() + 6_000)
    await jwt({ token: { ...staleToken('shared-2'), roleCheckedAt: Date.now() - 6 * MIN } })
    expect(findUnique).toHaveBeenCalledTimes(2)
  })

  it('does not share lookups between different users', async () => {
    findUnique.mockResolvedValue({ role: 'OWNER' })
    await Promise.all([jwt({ token: staleToken('shared-3a') }), jwt({ token: staleToken('shared-3b') })])
    expect(findUnique).toHaveBeenCalledTimes(2)
  })

  it('stamps the token with when the DB was actually read, so staleness stays bounded by 5 minutes', async () => {
    findUnique.mockResolvedValue({ role: 'OWNER' })
    const first = await jwt({ token: staleToken('shared-4') })
    const readAt = first?.roleCheckedAt as number

    jest.setSystemTime(Date.now() + 10_000)
    const reused = await jwt({ token: { ...staleToken('shared-4'), roleCheckedAt: Date.now() - 6 * MIN } })
    expect(reused?.roleCheckedAt).toBe(readAt)
  })

  it('a failed lookup is shared by the parallel requests, not cached, and the next call retries', async () => {
    findUnique.mockRejectedValueOnce(new Error('db down'))
    const results = await Promise.all([jwt({ token: staleToken('shared-5') }), jwt({ token: staleToken('shared-5') })])
    expect(findUnique).toHaveBeenCalledTimes(1)
    expect(results.map((t) => t?.role)).toEqual(['OWNER', 'OWNER'])

    findUnique.mockResolvedValue({ role: 'GUEST' })
    expect((await jwt({ token: staleToken('shared-5') }))?.role).toBe('GUEST')
    expect(findUnique).toHaveBeenCalledTimes(2)
  })

  it('a deleted user ends every parallel session', async () => {
    findUnique.mockResolvedValue(null)
    const results = await Promise.all([jwt({ token: staleToken('shared-6') }), jwt({ token: staleToken('shared-6') })])
    expect(results).toEqual([null, null])
    expect(findUnique).toHaveBeenCalledTimes(1)
  })
})
