import { NextRequest } from 'next/server'
import { proxy } from '@/proxy'
import { auth } from '@/shared/lib/auth'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock

function run(path: string, session: { user: { role: string; email: string } } | null) {
  mockAuth.mockResolvedValue(session)
  return proxy(new NextRequest(`http://localhost${path}`))
}

const guest = { user: { role: 'GUEST', email: 'g@x.com' } }
const owner = { user: { role: 'OWNER', email: 'o@x.com' } }

describe('proxy guest redirects', () => {
  it('sends a guest-role user away from /dashboard to the guest login tab, without putting their email in the URL', async () => {
    const res = await run('/dashboard', guest)
    const location = new URL(res.headers.get('location')!)
    expect(location.pathname + location.search).toBe('/login?tab=guest')
    expect(res.headers.get('location')).not.toContain('g%40x.com')
  })

  it('does not redirect a signed-in guest away from /login (no redirect loop with /portal)', async () => {
    const res = await run('/login', guest)
    expect(res.headers.get('location')).toBeNull()
  })

  it('keeps sending anonymous visitors of /dashboard to /login (preserved)', async () => {
    const res = await run('/dashboard', null)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login')
  })

  it('keeps sending a signed-in owner from /login to /dashboard (preserved)', async () => {
    const res = await run('/login', owner)
    expect(new URL(res.headers.get('location')!).pathname).toBe('/dashboard')
  })
})
