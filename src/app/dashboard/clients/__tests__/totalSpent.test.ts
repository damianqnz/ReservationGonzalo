/** @jest-environment node */
import type { ReactElement } from 'react'
import { NextRequest } from 'next/server'
import ClientsPage from '../page'
import { GET as list } from '@/app/api/dashboard/clients/route'
import { GET as exportCsv } from '@/app/api/dashboard/clients/export/route'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({ db: { booking: { findMany: jest.fn() }, property: { findMany: jest.fn() } } }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn(async () => ({ user: { id: 'me', role: 'OWNER' } })) }))
jest.mock('@/shared/lib/authz', () => ({
  requireRole: jest.fn(async () => ({ ok: true, user: { id: 'me', role: 'OWNER' } })),
  resolvePropertyFilter: jest.fn(async () => ({ propertyId: { in: ['p'] } })),
}))
jest.mock('../ClientsClient', () => () => null)

const stay = (checkIn: string, discountAmount: number | null) => ({
  guestName: 'Ana', guestEmail: 'ana@a.com', guestPhone: null, guestCountry: null, acceptedMarketing: false,
  totalPrice: 770, discountAmount, checkIn: new Date(checkIn), source: 'DIRECT', property: { title: 'Casa' },
})

beforeEach(() => {
  ;(db.property.findMany as jest.Mock).mockResolvedValue([{ id: 'p', title: 'Casa' }])
  // Selected columns only, so a missing discountAmount select fails here
  ;(db.booking.findMany as jest.Mock).mockImplementation(async ({ select }: { select: Record<string, unknown> }) =>
    [stay('2027-06-01', 690), stay('2027-05-01', null)].map((b) =>
      Object.fromEntries(Object.entries(b).filter(([key]) => key in select)),
    ),
  )
})

const get = (path: string) => new NextRequest(`http://localhost${path}`)

describe('money spent by a client is what was charged', () => {
  it('on the clients page', async () => {
    const page = (await ClientsPage()) as ReactElement<{ initialClients: { totalSpent: number }[] }>
    expect(page.props.initialClients[0].totalSpent).toBe(850)
  })

  it('in the clients API', async () => {
    const body = await (await list(get('/api/dashboard/clients'))).json()
    expect(body.data.clients[0].totalSpent).toBe(850)
  })

  it('in the CSV export', async () => {
    const csv = await (await exportCsv(get('/api/dashboard/clients/export'))).text()
    expect(csv).toContain('850.00')
    expect(csv).not.toContain('1540.00')
  })
})
