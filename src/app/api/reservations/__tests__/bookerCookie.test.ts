/** @jest-environment node */
import { NextRequest } from 'next/server'
import { POST } from '../route'
import { createReservation } from '@/domains/booking/services/reservationService'
import { isBooker } from '@/domains/booking/services/guestLink'

jest.mock('@/domains/booking/services/reservationService', () => ({
  createReservation: jest.fn(),
  listReservations: jest.fn(),
}))
jest.mock('@/domains/booking/validations/bookingSchema', () => ({
  createReservationSchema: { parse: (body: object) => body },
  listReservationsQuerySchema: {},
}))
jest.mock('@/domains/settings/services/settingsService', () => ({
  assertBookingsOpen: jest.fn(),
  MaintenanceModeError: class extends Error {},
}))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))
jest.mock('@/shared/lib/authz', () => ({ requireRole: jest.fn(), isAdmin: jest.fn() }))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

const post = () =>
  POST(
    new NextRequest('http://localhost/api/reservations', {
      method: 'POST',
      body: JSON.stringify({ checkIn: '2027-06-10', checkOut: '2027-06-12' }),
    }),
  )

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret'
  delete process.env.NEXTAUTH_SECRET
  jest.mocked(createReservation).mockResolvedValue({ id: 'bk1' } as never)
})

describe('POST /api/reservations: the browser that booked', () => {
  it('gets an httpOnly, lax cookie proving it made this booking and no other', async () => {
    const res = await post()
    const cookie = res.cookies.get('rg_booker_bk1')!

    expect(res.status).toBe(201)
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: 86400 })
    expect(isBooker('bk1', cookie.value)).toBe(true)
    expect(isBooker('bk2', cookie.value)).toBe(false)
  })

  it('still creates the booking when the cookie cannot be signed', async () => {
    delete process.env.AUTH_SECRET
    const res = await post()
    expect(res.status).toBe(201)
    expect(res.cookies.getAll()).toEqual([])
  })
})
