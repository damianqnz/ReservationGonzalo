import { summariseAccess } from '../accessStatus'

const NOW = new Date('2027-06-01T10:00:00Z')
const stay = {
  status: 'CONFIRMED',
  paymentStatus: 'PAID',
  checkIn: new Date('2027-06-10T00:00:00Z'),
  checkOut: new Date('2027-06-14T00:00:00Z'),
  property: {
    checkInTime: '15:00', checkOutTime: '11:00', accessAutoSend: true, accessSendHoursBefore: 24,
    accessCode: '4321#' as string | null, wifiName: null, wifiPassword: null, floor: null, accessInstructions: null,
    contactPhone: null,
  },
  messages: [] as Parameters<typeof summariseAccess>[0]['messages'],
}
const row = (data: Partial<(typeof stay.messages)[number]>) => ({
  kind: 'ACCESS_DETAILS', trigger: 'AUTO', status: 'SENT', failureReason: null,
  sentAt: null as Date | null, updatedAt: NOW, ...data,
}) as (typeof stay.messages)[number]
const summary = (data: Partial<typeof stay> = {}) => summariseAccess({ ...stay, ...data }, NOW)

describe('summariseAccess', () => {
  it('says when an eligible booking is scheduled for', () => {
    expect(summary()).toMatchObject({ sent: null, failure: null, scheduledFor: '2027-06-09T14:00:00.000Z', hostSends: false, refusal: null, missing: [] })
  })

  it('says who sends when automatic sending is off, and that unpaid bookings wait', () => {
    expect(summary({ property: { ...stay.property, accessAutoSend: false } })).toMatchObject({ scheduledFor: null, hostSends: true })
    expect(summary({ paymentStatus: 'UNPAID' })).toMatchObject({ scheduledFor: null, unpaid: true })
  })

  it('keeps the last successful send and shows a later failure', () => {
    const sentAt = new Date('2027-05-30T10:00:00Z')
    const result = summary({
      messages: [
        row({ trigger: 'MANUAL', sentAt, updatedAt: sentAt }),
        row({ trigger: 'MANUAL', status: 'FAILED', failureReason: 'RATE_LIMITED' }),
      ],
    })
    expect(result.sent).toEqual({ at: sentAt.toISOString(), trigger: 'MANUAL' })
    expect(result.failure).toEqual({ at: NOW.toISOString(), reason: 'RATE_LIMITED' })
    expect(result.scheduledFor).toBeNull()
  })

  it('tells a send in progress from an interrupted one', () => {
    expect(summary({ messages: [row({ status: 'PENDING' })] })).toMatchObject({ sending: true, failure: null })
    const old = new Date(NOW.getTime() - 6 * 60_000)
    expect(summary({ messages: [row({ status: 'PENDING', updatedAt: old })] })).toMatchObject({
      sending: false,
      failure: { reason: 'INTERRUPTED' },
    })
  })

  it('reports failed reminder and review emails', () => {
    const result = summary({ messages: [row({ kind: 'CHECK_IN_REMINDER', status: 'FAILED', failureReason: 'TIMEOUT' })] })
    expect(result.otherFailures).toEqual([{ kind: 'CHECK_IN_REMINDER', reason: 'TIMEOUT', at: NOW.toISOString() }])
    expect(result.failure).toBeNull()
  })

  it.each([
    [{ status: 'CANCELLED' }, 'CANCELLED'],
    [{ paymentStatus: 'REFUNDED' }, 'REFUNDED'],
    [{ status: 'PENDING', paymentStatus: 'UNPAID' }, 'PENDING'],
    [{ checkOut: new Date('2027-05-01T00:00:00Z') }, 'PAST'],
  ])('refuses %o as %s and schedules nothing', (data, refusal) => {
    expect(summary(data)).toMatchObject({ refusal, scheduledFor: null, missing: [] })
  })

  it('points out missing access data', () => {
    expect(summary({ property: { ...stay.property, accessCode: null } }).missing).toEqual(['entry'])
  })
})
