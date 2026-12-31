import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { seedTwoOwners, owner1, guest } from '@/shared/lib/__tests__/helpers/fixtures'
import { GET as availability } from '@/app/api/availability/route'
import { POST as checkout } from '@/app/api/checkout/route'
import { POST as couponsValidate } from '@/app/api/coupons/validate/route'
import { POST as couponsCreate } from '@/app/api/coupons/route'
import { POST as couponsApply } from '@/app/api/coupons/apply/route'
import { GET as pricing } from '@/app/api/pricing/route'
import { GET as search } from '@/app/api/properties/search/route'
import { GET as geocode } from '@/app/api/geocode/route'
import { POST as calendarBlock } from '@/app/api/calendar/block/route'
import { POST as manualBooking } from '@/app/api/reservations/manual/route'
import { POST as pushSubscribe } from '@/app/api/push/subscribe/route'
import { POST as emailCheckin } from '@/app/api/emails/checkin/route'
import { GET as reviewsList } from '@/app/api/reviews/route'
import { POST as reviewsImport } from '@/app/api/reviews/import/route'
import { GET as guestBookings } from '@/app/api/guest/bookings/route'
import { POST as icalImport } from '@/app/api/ical/import/route'
import { GET as clients } from '@/app/api/dashboard/clients/route'
import { GET as notificationsList } from '@/app/api/notifications/route'
import { PATCH as notificationsReadAll } from '@/app/api/notifications/read-all/route'
import { PATCH as notificationRead } from '@/app/api/notifications/[id]/read/route'
import { PATCH as reviewPatch } from '@/app/api/reviews/[id]/route'
import { PATCH as settingsProfile } from '@/app/api/settings/profile/route'
import { GET as maintenanceGet, POST as maintenancePost } from '@/app/api/settings/maintenance/route'
import { GET as notifPrefsGet, PATCH as notifPrefsPatch } from '@/app/api/settings/notifications/route'
import { DELETE as icalDelete } from '@/app/api/ical/import/route'
import { GET as invoices } from '@/app/api/dashboard/invoices/route'
import { GET as invoiceErrors } from '@/app/api/dashboard/invoices/errors/route'
import { GET as invoiceDetail } from '@/app/api/dashboard/invoices/[id]/route'
import { POST as invoiceIssue } from '@/app/api/dashboard/invoices/[id]/issue/route'
import { POST as invoiceResend } from '@/app/api/dashboard/invoices/[id]/resend/route'
import { GET as invoicePdf } from '@/app/api/dashboard/invoices/[id]/pdf/route'
import { GET as invoiceOpen } from '@/app/api/dashboard/invoices/[id]/open/route'
import { GET as invoicingGet, PATCH as invoicingPatch } from '@/app/api/settings/invoicing/route'
import { POST as invoicingCheck } from '@/app/api/settings/invoicing/connection/route'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/webPush', () => ({}))
jest.mock('@/domains/notification/services/emailService', () => ({ sendCheckInInstructionsToGuest: jest.fn() }))
jest.mock('@/domains/payment/services/paymentService', () => ({ createCheckoutSession: jest.fn() }))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))
jest.mock('@/domains/settings/services/settingsService', () => ({
  assertBookingsOpen: jest.fn(async () => undefined),
  MaintenanceModeError: class MaintenanceModeError extends Error {},
}))

const mockAuth = auth as unknown as jest.Mock

const get = (path: string) => new NextRequest(`http://localhost${path}`)
const post = (path: string, body: unknown = {}) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

// Every request below fails validation: the contract is a string `error`,
// `data: null`, and the per-field messages under `details` (never in `error`).
const invalidRequests: [string, () => Promise<Response>][] = [
  ['GET /api/availability', () => availability(get('/api/availability?startDate=bad&endDate=bad'))],
  ['POST /api/checkout', () => checkout(post('/api/checkout'))],
  ['POST /api/coupons/validate', () => couponsValidate(post('/api/coupons/validate'))],
  ['POST /api/coupons', () => couponsCreate(post('/api/coupons'))],
  ['POST /api/coupons/apply', () => couponsApply(post('/api/coupons/apply'))],
  ['GET /api/pricing', () => pricing(get('/api/pricing'))],
  ['GET /api/properties/search', () => search(get('/api/properties/search?guests=-1'))],
  ['GET /api/geocode', () => geocode(get('/api/geocode'))],
  ['POST /api/calendar/block', () => calendarBlock(post('/api/calendar/block'))],
  ['POST /api/reservations/manual', () => manualBooking(post('/api/reservations/manual'))],
  ['POST /api/push/subscribe', () => pushSubscribe(post('/api/push/subscribe'))],
  ['POST /api/emails/checkin', () => emailCheckin(post('/api/emails/checkin'))],
  ['GET /api/reviews', () => reviewsList(get('/api/reviews?status=bogus'))],
  ['POST /api/reviews/import', () => reviewsImport(post('/api/reviews/import'))],
  ['GET /api/guest/bookings', () => guestBookings(get('/api/guest/bookings?email=not-an-email&code=x'))],
  ['POST /api/ical/import', () => icalImport(post('/api/ical/import'))],
  ['GET /api/dashboard/clients', () => clients(get('/api/dashboard/clients?period=bogus'))],
  ['GET /api/dashboard/invoices', () => invoices(get('/api/dashboard/invoices?status=bogus'))],
  [
    'PATCH /api/settings/invoicing',
    () => invoicingPatch(new NextRequest('http://localhost/api/settings/invoicing', { method: 'PATCH', body: '{}' })),
  ],
]

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockResolvedValue({ user: owner1 })
})

describe('validation failures keep the { data, error } contract (S29)', () => {
  it.each(invalidRequests)('%s', async (_name, call) => {
    const res = await call()
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.data).toBeNull()
    expect(typeof body.error).toBe('string')
    expect(body.error).not.toBe('')
    expect(body.details && typeof body.details).toBe('object')
  })
})

// Role guards come from requireRole / requireSession: 401 anonymous, 403 for a non-owner role,
// always with the { data: null, error } body.
const patch = (path: string, body: unknown = {}) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const params = { params: Promise.resolve({ id: 'x' }) }

const ownerOnlyRoutes: [string, () => Promise<Response>][] = [
  ['GET /api/reviews', () => reviewsList(get('/api/reviews'))],
  ['PATCH /api/reviews/[id]', () => reviewPatch(patch('/api/reviews/x', { action: 'approve' }), params)],
  ['POST /api/reviews/import', () => reviewsImport(post('/api/reviews/import'))],
  ['GET /api/notifications', () => notificationsList(get('/api/notifications'))],
  ['PATCH /api/notifications/read-all', () => notificationsReadAll()],
  ['PATCH /api/settings/profile', () => settingsProfile(patch('/api/settings/profile', { name: 'A' }))],
  ['GET /api/settings/maintenance', () => maintenanceGet()],
  ['POST /api/settings/maintenance', () => maintenancePost(post('/api/settings/maintenance', { enabled: true }))],
  ['GET /api/settings/notifications', () => notifPrefsGet()],
  ['PATCH /api/settings/notifications', () => notifPrefsPatch(patch('/api/settings/notifications', {}))],
  ['POST /api/emails/checkin', () => emailCheckin(post('/api/emails/checkin', { bookingId: 'b' }))],
  ['POST /api/ical/import', () => icalImport(post('/api/ical/import'))],
  ['DELETE /api/ical/import', () => icalDelete(new NextRequest('http://localhost/api/ical/import?syncId=s', { method: 'DELETE' }))],
  ['GET /api/dashboard/invoices', () => invoices(get('/api/dashboard/invoices'))],
  ['GET /api/dashboard/invoices/errors', () => invoiceErrors(get('/api/dashboard/invoices/errors'))],
  ['GET /api/dashboard/invoices/[id]', () => invoiceDetail(get('/api/dashboard/invoices/x'), params)],
  ['POST /api/dashboard/invoices/[id]/issue', () => invoiceIssue(post('/api/dashboard/invoices/x/issue'), params)],
  ['POST /api/dashboard/invoices/[id]/resend', () => invoiceResend(post('/api/dashboard/invoices/x/resend'), params)],
  ['GET /api/dashboard/invoices/[id]/pdf', () => invoicePdf(get('/api/dashboard/invoices/x/pdf'), params)],
  ['GET /api/dashboard/invoices/[id]/open', () => invoiceOpen(get('/api/dashboard/invoices/x/open'), params)],
  ['GET /api/settings/invoicing', () => invoicingGet()],
  ['PATCH /api/settings/invoicing', () => invoicingPatch(patch('/api/settings/invoicing', { autoIssue: false }))],
  ['POST /api/settings/invoicing/connection', () => invoicingCheck()],
]

const sessionOnlyRoutes: [string, () => Promise<Response>][] = [
  ['POST /api/push/subscribe', () => pushSubscribe(post('/api/push/subscribe'))],
  ['PATCH /api/notifications/[id]/read', () => notificationRead(patch('/api/notifications/x/read'), params)],
]

describe('role guards (S18, S29)', () => {
  it.each(ownerOnlyRoutes)('%s: anonymous 401, guest 403', async (_name, call) => {
    mockAuth.mockResolvedValue(null)
    const anon = await call()
    expect(anon.status).toBe(401)
    expect(await anon.json()).toEqual({ data: null, error: 'Unauthorized.' })

    mockAuth.mockResolvedValue({ user: guest })
    const denied = await call()
    expect(denied.status).toBe(403)
    expect(await denied.json()).toEqual({ data: null, error: 'Forbidden.' })
  })

  it.each(sessionOnlyRoutes)('%s: anonymous 401', async (_name, call) => {
    mockAuth.mockResolvedValue(null)
    const anon = await call()
    expect(anon.status).toBe(401)
    expect(await anon.json()).toEqual({ data: null, error: 'Unauthorized.' })
  })
})
