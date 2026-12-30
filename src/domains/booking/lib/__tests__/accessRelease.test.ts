import { accessRelease, guestStayState, stayInstant } from '../accessRelease'

const base = {
  status: 'CONFIRMED',
  paymentStatus: 'PAID',
  checkIn: new Date('2027-06-10T00:00:00Z'),
  checkOut: new Date('2027-06-14T00:00:00Z'),
  checkInTime: '15:00',
  checkOutTime: '11:00',
  autoSend: true,
  hoursBefore: 24,
  sent: false,
}
// Lisbon is UTC+1 in June
const RELEASE = new Date('2027-06-09T14:00:00Z')
const END = new Date('2027-06-14T10:00:00Z')
const at = (date: Date, ms = 0) => new Date(date.getTime() + ms)

describe('stayInstant (property wall clock in Europe/Lisbon)', () => {
  it.each([
    ['2027-06-10', '15:00', '2027-06-10T14:00:00.000Z'],
    ['2027-01-10', '15:00', '2027-01-10T15:00:00.000Z'],
    ['2027-03-28', '15:00', '2027-03-28T14:00:00.000Z'],
    ['2027-10-31', '15:00', '2027-10-31T15:00:00.000Z'],
    ['2027-06-10', 'not a time', '2027-06-10T14:00:00.000Z'],
  ])('%s at "%s" is %s', (day, time, expected) => {
    expect(stayInstant(new Date(`${day}T00:00:00Z`), time, '15:00').toISOString()).toBe(expected)
  })
})

describe('accessRelease', () => {
  it('is scheduled for the configured hours before check-in', () => {
    expect(accessRelease(base, at(RELEASE, -1))).toEqual({ released: false, reason: 'SCHEDULED', releaseAt: RELEASE })
    expect(accessRelease(base, RELEASE)).toEqual({ released: true, releaseAt: RELEASE, endsAt: END })
  })

  it('counts the hours of the property setting', () => {
    expect(accessRelease({ ...base, hoursBefore: 48 }, at(RELEASE, -24 * 3600_000))).toMatchObject({ released: true })
  })

  it('stays released until check-out, then never again', () => {
    expect(accessRelease(base, at(END, -1))).toMatchObject({ released: true })
    expect(accessRelease(base, END)).toEqual({ released: false, reason: 'STAY_OVER', releaseAt: null })
    expect(accessRelease({ ...base, sent: true }, END)).toMatchObject({ released: false, reason: 'STAY_OVER' })
  })

  it('with automatic sending off waits for the host, and is released once sent', () => {
    const manual = { ...base, autoSend: false }
    expect(accessRelease(manual, at(RELEASE, 3600_000))).toEqual({ released: false, reason: 'HOST_SENDS', releaseAt: null })
    expect(accessRelease({ ...manual, sent: true }, at(RELEASE, -30 * 24 * 3600_000))).toMatchObject({ released: true })
  })

  it.each([
    ['PENDING', 'PAID'],
    ['CANCELLED', 'PAID'],
    ['COMPLETED', 'PAID'],
    ['NO_SHOW', 'PAID'],
    ['CONFIRMED', 'REFUNDED'],
  ])('never releases a %s / %s booking, even after a send', (status, paymentStatus) => {
    expect(accessRelease({ ...base, status, paymentStatus, sent: true }, RELEASE)).toEqual({
      released: false,
      reason: 'NOT_ELIGIBLE',
      releaseAt: null,
    })
  })
})

describe('guestStayState', () => {
  it.each([
    ['CONFIRMED', 'PAID', -1, 'confirmed'],
    ['CONFIRMED', 'UNPAID', -1, 'confirmed'],
    ['PENDING', 'UNPAID', -1, 'pending'],
    ['CANCELLED', 'PAID', -1, 'cancelled'],
    ['CANCELLED', 'REFUNDED', -1, 'refunded'],
    ['CONFIRMED', 'REFUNDED', -1, 'refunded'],
    ['NO_SHOW', 'PAID', -1, 'noShow'],
    ['COMPLETED', 'PAID', -1, 'past'],
    ['CONFIRMED', 'PAID', 0, 'past'],
    ['CANCELLED', 'PAID', 0, 'cancelled'],
  ])('%s / %s at check-out%i ms is %s', (status, paymentStatus, offset, expected) => {
    expect(guestStayState({ ...base, status, paymentStatus }, at(END, offset))).toBe(expected)
  })
})

describe('accessRelease — a booking the host sent the details to by hand (L3)', () => {
  const early = at(RELEASE, -48 * 3600_000)

  it.each(['UNPAID', 'PARTIAL'])('releases a sent %s booking, and only a sent one', (paymentStatus) => {
    expect(accessRelease({ ...base, paymentStatus, sent: true }, early)).toMatchObject({ released: true })
    expect(accessRelease({ ...base, paymentStatus }, RELEASE)).toMatchObject({ released: false, reason: 'NOT_ELIGIBLE' })
  })

  it('never releases a refunded or cancelled booking, sent or not', () => {
    for (const data of [{ paymentStatus: 'REFUNDED' }, { status: 'CANCELLED' }]) {
      expect(accessRelease({ ...base, ...data, sent: true }, RELEASE)).toMatchObject({ released: false })
    }
  })
})
