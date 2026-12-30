import { renderToStaticMarkup } from 'react-dom/server'
import { AccessBadge, AccessDelivery, ConfirmationDelivery } from '../AccessDelivery'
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
  missing: [], refusal: null, unpaid: false, otherFailures: [], confirmation: null, shareLink: true,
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

  it('does not hand the codes of an unpaid booking to WhatsApp without the warning', () => {
    const out = html({ unpaid: true })
    expect(out).not.toContain('wa.me/')
    expect(out).toMatch(/<button[^>]*>(?:<svg.*?<\/svg>)?WhatsApp<\/button>/)
  })

  it('lists a failed reminder', () => {
    expect(html({ otherFailures: [{ kind: 'CHECK_IN_REMINDER', reason: 'TIMEOUT', at: AT, resendable: false }] })).toContain('reminderFailed')
  })

  it('offers to retry a failed email only while it still makes sense', () => {
    const failure = (resendable: boolean) =>
      html({ refusal: 'PAST', otherFailures: [{ kind: 'REVIEW_INVITATION', reason: 'TIMEOUT', at: AT, resendable }] })
    expect(failure(true)).toContain('>retryReview<')
    expect(failure(false)).not.toContain('<button')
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

  it('is a button only when there is something to say', () => {
    const open = (access: Partial<AccessSummary>) =>
      renderToStaticMarkup(<AccessBadge access={{ ...summary, ...access }} onOpen={() => {}} />)
    expect(open({})).toBe('')
    expect(open({ hostSends: true })).toMatch(/^<button type="button"/)
  })
})

describe('ConfirmationDelivery', () => {
  const view = (access: Partial<AccessSummary>, data: Partial<BookingRow> = {}) =>
    renderToStaticMarkup(<ConfirmationDelivery booking={{ ...booking(access), ...data }} />)
  const failure = { at: AT, reason: 'SENDER_NOT_VERIFIED' as const }

  it('says when the guest got it and offers to send it again', () => {
    const out = view({ confirmation: { sent: { at: AT, trigger: 'AUTO' }, failure: null, sending: false } })
    expect(out).toContain('confirmation.title')
    expect(out).toContain('confirmation.sentAuto(')
    expect(out).toContain('>resend<')
  })

  it('says it did not arrive and why, with retry and the booking link by WhatsApp', () => {
    const out = view({ confirmation: { sent: null, failure, sending: false } })
    expect(out).toContain('confirmation.failed(')
    expect(out).toContain('reasons.SENDER_NOT_VERIFIED')
    expect(out).toContain('>retry<')
    expect(out).toContain('href="/api/emails/whatsapp?bookingId=b1"')
    // The signed link is only minted by that click
    expect(out).not.toContain('token')
  })

  it('claims nothing without a record: just the link to share', () => {
    const out = view({ confirmation: null })
    expect(out).toContain('confirmation.linkTitle')
    expect(out).not.toContain('confirmation.title')
    expect(out).not.toContain('confirmation.failed(')
    expect(out).not.toContain('<button')
    expect(out).toContain('/api/emails/whatsapp?bookingId=b1')
  })

  it('renders nothing when there is nothing to say or share', () => {
    expect(view({ confirmation: null, shareLink: false })).toBe('')
    expect(view({ confirmation: null }, { guestPhone: null })).toBe('')
  })

  it('flags an undelivered confirmation in the list', () => {
    const out = renderToStaticMarkup(
      <AccessBadge access={{ ...summary, confirmation: { sent: null, failure, sending: false } }} />,
    )
    expect(out).toContain('badge.emailFailed')
  })
})
