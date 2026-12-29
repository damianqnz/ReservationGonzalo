/** @jest-environment node */
import { NextRequest } from 'next/server'
import { GET } from '../route'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: { property: { findUniqueOrThrow: jest.fn() }, room: { findUniqueOrThrow: jest.fn() } },
}))

const find = (db as unknown as { property: { findUniqueOrThrow: jest.Mock } }).property.findUniqueOrThrow
const get = (query: string) => GET(new NextRequest(`http://localhost/api/pricing?${query}`))

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}))

describe('GET /api/pricing', () => {
  it('answers 404 without leaking database errors', async () => {
    find.mockRejectedValue(Object.assign(new Error('Invalid `db.property` invocation in /srv/app'), { code: 'P2025' }))
    const res = await get('propertyId=x&checkIn=2027-01-04&checkOut=2027-01-05')
    expect(res.status).toBe(404)
    await expect(res.json()).resolves.toEqual({ data: null, error: 'Property not found.' })
  })

  it('answers 500 with a generic message for unexpected failures', async () => {
    find.mockRejectedValue(new Error('connection refused at 10.0.0.1'))
    const res = await get('propertyId=x&checkIn=2027-01-04&checkOut=2027-01-05')
    expect(res.status).toBe(500)
    await expect(res.json()).resolves.toEqual({ data: null, error: 'An unexpected error occurred.' })
  })

  it('answers 400 for an absurd range', async () => {
    const res = await get('propertyId=x&checkIn=2027-01-04&checkOut=9999-12-31')
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toEqual({ data: null, error: 'Stay cannot be longer than 730 nights' })
  })

  it('accepts calendar days only, so a timestamp can never shift the stay', async () => {
    const res = await get('propertyId=x&checkIn=2027-01-04T00:00:00.000Z&checkOut=2027-01-05')
    expect(res.status).toBe(400)
  })
})
