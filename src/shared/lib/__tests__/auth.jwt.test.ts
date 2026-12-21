import { db } from '@/shared/lib/db'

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
jest.mock('@/shared/lib/db', () => ({ db: { user: { findUnique: jest.fn() } } }))

const findUnique = db.user.findUnique as unknown as jest.Mock
const MIN = 60_000

beforeAll(async () => {
  await import('@/shared/lib/auth')
})

beforeEach(() => {
  findUnique.mockReset()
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
    const signedIn = await jwt({ token: {}, user: { id: 'u1', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 4 * MIN)
    const token = await jwt({ token: signedIn! })
    expect(findUnique).not.toHaveBeenCalled()
    expect(token?.role).toBe('OWNER')
  })

  it('re-reads the role after 5 minutes and picks up a demotion', async () => {
    const signedIn = await jwt({ token: {}, user: { id: 'u1', role: 'OWNER', email: 'a@b.c' } })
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
    const signedIn = await jwt({ token: {}, user: { id: 'u1', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 6 * MIN)
    findUnique.mockResolvedValue(null)
    expect(await jwt({ token: signedIn! })).toBeNull()
  })

  it('keeps the current role if the refresh query fails', async () => {
    const signedIn = await jwt({ token: {}, user: { id: 'u1', role: 'OWNER', email: 'a@b.c' } })
    jest.setSystemTime(Date.now() + 6 * MIN)
    findUnique.mockRejectedValue(new Error('db down'))
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    expect((await jwt({ token: signedIn! }))?.role).toBe('OWNER')
  })
})
