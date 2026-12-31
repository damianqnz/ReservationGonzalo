import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { sendAccessIfDue } from '@/domains/notification/services/guestMessageService'
import { PATCH } from '../route'
import { db, resetTables, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

const mockStripe = { paymentIntents: { retrieve: jest.fn(), cancel: jest.fn() } }
jest.mock('@/domains/invoicing/services/invoiceCancellationService', () => ({ syncInvoiceWithBooking: jest.fn() }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))
jest.mock('stripe', () => jest.fn(() => mockStripe))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/logger', () => ({ logError: jest.fn() }))

type Row = Record<string, unknown>
Object.assign(db.booking, {
  updateMany: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
    const rows = tables.booking.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v))
    rows.forEach((r) => Object.assign(r, data))
    return { count: rows.length }
  }),
})

const cancel = () =>
  PATCH(
    new NextRequest('http://localhost/api/reservations/b1', {
      method: 'PATCH',
      body: JSON.stringify({ status: 'CANCELLED' }),
    }),
    { params: Promise.resolve({ id: 'b1' }) },
  )
const booking = () => tables.booking[0]

beforeEach(() => {
  jest.clearAllMocks()
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  ;(auth as unknown as jest.Mock).mockResolvedValue({ user: { id: 'o1', role: 'OWNER', email: 'o@x.com' } })
  resetTables({
    property: [{ id: 'p1', ownerId: 'o1' }],
    booking: [
      {
        id: 'b1', propertyId: 'p1', status: 'PENDING', paymentStatus: 'UNPAID', source: 'WEBSITE',
        paymentIntentId: 'pi_1', totalPrice: 80,
      },
    ],
  })
  mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'requires_payment_method' })
  mockStripe.paymentIntents.cancel.mockResolvedValue({ status: 'canceled' })
})

describe('PATCH /api/reservations/[id] host cancellation (S8)', () => {
  it('cancels the PaymentIntent first, outside any transaction, then the booking', async () => {
    mockStripe.paymentIntents.cancel.mockImplementation(async () => {
      expect(booking().status).toBe('PENDING')
      expect(db.$transaction).not.toHaveBeenCalled()
      return { status: 'canceled' }
    })
    expect((await cancel()).status).toBe(200)
    expect(booking().status).toBe('CANCELLED')
    expect(mockStripe.paymentIntents.cancel).toHaveBeenCalledWith('pi_1')
  })

  it.each([
    ['succeeded', 'PAYMENT_IN_PROGRESS'],
    ['processing', 'PAYMENT_IN_PROGRESS'],
  ])('refuses a %s payment with %s and changes nothing', async (status, code) => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status, amount: 8000, currency: 'eur' })
    const res = await cancel()
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ data: null, code })
    expect(booking().status).toBe('PENDING')
  })

  it('cancels a booking whose payment was fully refunded, and marks it REFUNDED', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'succeeded', latest_charge: { refunded: true } })
    expect((await cancel()).status).toBe(200)
    expect(booking()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'REFUNDED' })
    expect(mockStripe.paymentIntents.retrieve).toHaveBeenCalledWith('pi_1', { expand: ['latest_charge'] })
    expect(mockStripe.paymentIntents.cancel).not.toHaveBeenCalled()
  })

  it('refuses a payment that does not match the booking with PAYMENT_MISMATCH', async () => {
    mockStripe.paymentIntents.retrieve.mockResolvedValue({ status: 'succeeded', amount: 100, currency: 'eur' })
    const res = await cancel()
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ data: null, code: 'PAYMENT_MISMATCH' })
    expect(booking()).toMatchObject({ status: 'PENDING', paymentStatus: 'UNPAID' })
  })

  it('cancels when Stripe does not know the PaymentIntent', async () => {
    mockStripe.paymentIntents.retrieve.mockRejectedValue(
      Object.assign(new Error('No such payment_intent'), { code: 'resource_missing' }),
    )
    expect((await cancel()).status).toBe(200)
    expect(booking()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'UNPAID' })
  })

  it('refuses when Stripe cannot answer', async () => {
    mockStripe.paymentIntents.retrieve.mockRejectedValue(new Error('stripe down'))
    const res = await cancel()
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ code: 'PAYMENT_UNVERIFIED' })
    expect(booking().status).toBe('PENDING')
  })

  it('refuses when checkout stored another PaymentIntent meanwhile', async () => {
    mockStripe.paymentIntents.cancel.mockImplementation(async () => {
      booking().paymentIntentId = 'pi_2'
      return { status: 'canceled' }
    })
    const res = await cancel()
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ code: 'PAYMENT_UNVERIFIED' })
    expect(booking().status).toBe('PENDING')
  })
})

describe('PATCH /api/reservations/[id] — access details after a host change', () => {
  const patch = (body: Row) =>
    PATCH(new NextRequest('http://localhost/api/reservations/b1', { method: 'PATCH', body: JSON.stringify(body) }), {
      params: Promise.resolve({ id: 'b1' }),
    })

  it.each([{ status: 'CONFIRMED' }, { paymentStatus: 'PAID' }])('checks whether they are due after %o', async (body) => {
    expect((await patch(body)).status).toBe(200)
    expect(sendAccessIfDue).toHaveBeenCalledWith({ bookingIds: ['b1'] })
  })

  it('does not after a change that cannot make them due', async () => {
    await patch({ ownerNotes: 'note' })
    await cancel()
    expect(sendAccessIfDue).not.toHaveBeenCalled()
  })
})
