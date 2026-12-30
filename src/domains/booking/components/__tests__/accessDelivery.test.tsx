import { renderToStaticMarkup } from 'react-dom/server'
import { AccessBadge, AccessDelivery } from '../AccessDelivery'
import type { AccessSummary } from '@/domains/booking/lib/accessStatus'
import type { BookingRow } from '@/app/dashboard/reservations/page'

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join(',')})` : key,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))

const summary: AccessSummary = {
  sent: null, failure: null, sending: false, scheduledFor: null, hostSends: false,
  missing: [], refusal: null, unpaid: false, otherFailures: [],
}
const booking = (access: Partial<AccessSummary> = {}) =>
  ({
    id: 'b1', guestName: 'Ana', guestEmail: 'ana@a.com', guestPhone: '+351 911 111 111',
    access: { ...summary, ...access },
    property: {
      id: 'p1', title: 'Casa', accessCode: '4321#', wifiName: 'Net', wifiPassword: 'pw', floor: null,
      accessInstructions: null, contactPhone: null,
    },
  }) as BookingRow
const html = (access: Partial<AccessSummary> = {}) =>
  renderToStaticMarkup(<AccessDelivery booking={booking(access)} />)
const AT = '2027-06-09T14:00:00.000Z'

describe('AccessDelivery', () => {
  it('shows the schedule in Lisbon time, with send and WhatsApp', () => {
    const out = html({ scheduledFor: AT })
    expect(out).toMatch(/scheduled\(Jun 9, 03:00.PM\)/)
    expect(out).toContain('>send<')
    expect(out).toContain('wa.me/351911111111')
  })

  it('shows when and how it was last sent and offers a resend', () => {
    const out = html({ sent: { at: AT, trigger: 'MANUAL' } })
    expect(out).toContain('sentManual(')
    expect(out).toContain('>resend<')
  })

  it('says why the last attempt failed', () => {
    const out = html({ failure: { at: AT, reason: 'SENDER_NOT_VERIFIED' } })
    expect(out).toContain('failed(')
    expect(out).toContain('reasons.SENDER_NOT_VERIFIED')
    expect(out).toContain('wa.me/')
  })

  it('points to the property when data is missing, and offers no send', () => {
    const out = html({ missing: ['entry'] })
    expect(out).toContain('/dashboard/properties/p1/access')
    expect(out).toContain('missing.entry')
    expect(out).not.toContain('>send<')
    expect(out).not.toContain('wa.me/')
  })

  it.each(['CANCELLED', 'REFUNDED', 'PAST', 'PENDING'] as const)('explains a %s booking and offers nothing', (refusal) => {
    const out = html({ refusal })
    expect(out).toContain(`refusals.${refusal}`)
    expect(out).not.toContain('<button')
    expect(out).not.toContain('wa.me/')
  })

  it('lists a failed reminder', () => {
    expect(html({ otherFailures: [{ kind: 'CHECK_IN_REMINDER', reason: 'TIMEOUT', at: AT }] })).toContain('reminderFailed')
  })
})

describe('AccessBadge', () => {
  const badge = (access: Partial<AccessSummary>) => renderToStaticMarkup(<AccessBadge access={{ ...summary, ...access }} />)

  it('puts what needs the host first', () => {
    expect(badge({ missing: ['entry'], scheduledFor: AT })).toContain('badge.missing')
    expect(badge({ failure: { at: AT, reason: 'UNKNOWN' }, scheduledFor: AT })).toContain('badge.failed')
    expect(badge({ sent: { at: AT, trigger: 'AUTO' } })).toContain('badge.sent(')
    expect(badge({ scheduledFor: AT })).toContain('badge.scheduled(')
    expect(badge({ hostSends: true })).toContain('badge.hostSends')
    expect(badge({ refusal: 'CANCELLED' })).toBe('')
  })
})
