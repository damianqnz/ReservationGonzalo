import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { GET as listClients } from '@/app/api/dashboard/clients/route'
import { GET as exportClients } from '@/app/api/dashboard/clients/export/route'
import { seedTwoOwners, owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'
import { tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))

const mockAuth = auth as unknown as jest.Mock
const req = (url: string) => new NextRequest(`http://localhost${url}`)

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockReset()
})

describe('GET /api/dashboard/clients (S3)', () => {
  it('401 / 403 for anonymous and guest callers', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await listClients(req('/api/dashboard/clients'))).status).toBe(401)
    mockAuth.mockResolvedValue({ user: guest })
    expect((await listClients(req('/api/dashboard/clients'))).status).toBe(403)
  })

  it('an owner only sees clients of their own properties', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const body = await (await listClients(req('/api/dashboard/clients'))).json()
    expect(body.data.clients.map((c: { guestEmail: string }) => c.guestEmail)).toEqual(['ana@a.com'])
  })

  it('a propertyId of another owner returns an empty result, never their data', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await listClients(req('/api/dashboard/clients?propertyId=p2'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      data: { clients: [], total: 0, stats: { total: 0, marketing: 0, topCountry: null, avgSpent: 0 } },
      error: null,
    })
  })

  it('returns stats for the whole filtered set, not just a page (S24)', async () => {
    const base = tables.booking[0]
    // 45 distinct clients (more than two 20-row pages) on the owner's property
    tables.booking = Array.from({ length: 45 }, (_, i) => ({
      ...base,
      id: `s${i}`,
      guestEmail: `s${i}@x.com`,
      guestName: `Guest ${i}`,
      guestCountry: i < 30 ? 'FR' : 'PT',
      acceptedMarketing: i % 3 === 0,
      totalPrice: 100,
    }))
    mockAuth.mockResolvedValue({ user: owner1 })
    const body = await (await listClients(req('/api/dashboard/clients'))).json()
    expect(body.data.total).toBe(45)
    expect(body.data.stats).toEqual({ total: 45, marketing: 15, topCountry: 'FR', avgSpent: 100 })

    const narrowed = await (await listClients(req('/api/dashboard/clients?country=PT'))).json()
    expect(narrowed.data.stats).toEqual({ total: 15, marketing: 5, topCountry: 'PT', avgSpent: 100 })
  })

  it('an own propertyId still filters', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const body = await (await listClients(req('/api/dashboard/clients?propertyId=p1'))).json()
    expect(body.data.total).toBe(1)
  })

  it('an admin can filter by any property', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    const body = await (await listClients(req('/api/dashboard/clients?propertyId=p2'))).json()
    expect(body.data.clients.map((c: { guestEmail: string }) => c.guestEmail)).toEqual(['bruno@b.com'])
  })
})

describe('GET /api/dashboard/clients/export (S3, S10)', () => {
  it('a propertyId of another owner yields a header-only CSV', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await exportClients(req('/api/dashboard/clients/export?propertyId=p2'))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain('bruno@b.com')
    expect(text.trim().split('\r\n')).toHaveLength(1)
  })

  it('is UTF-8 with a BOM', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await exportClients(req('/api/dashboard/clients/export'))
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
    expect(Array.from(new Uint8Array(await res.arrayBuffer()).slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])
  })

  it('neutralises formula injection in every cell', async () => {
    const base = tables.booking[0]
    const evil = ['=HYPERLINK("http://x")', '+SUM(1)', '-2+3', '@cmd', '\tTAB', '\rCR']
    tables.booking = evil.map((name, i) => ({
      ...base, id: `e${i}`, guestName: name, guestEmail: `e${i}@x.com`,
    }))
    mockAuth.mockResolvedValue({ user: owner1 })
    const text = await (await exportClients(req('/api/dashboard/clients/export'))).text()

    expect(text).toContain(`"'=HYPERLINK(""http://x"")"`)
    expect(text).toContain(`'+SUM(1),`)
    expect(text).toContain(`'-2+3,`)
    expect(text).toContain(`'@cmd,`)
    // no cell starts with a raw formula trigger
    const cells = text.split('\r\n').slice(1).filter(Boolean)
    for (const line of cells) expect(line).not.toMatch(/^[=+\-@]/)
    expect(text).not.toMatch(/(^|,)"?[=+@]/m)
    expect(text).toContain(`'\tTAB`)
  })

  it('does not alter harmless cells', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const text = await (await exportClients(req('/api/dashboard/clients/export'))).text()
    expect(text).toContain('Ana A,ana@a.com,')
    expect(text).toContain('Portugal')
  })
})
