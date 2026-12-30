import { createHmac } from 'node:crypto'
import {
  createGuestLinkToken,
  guestAccessPath,
  guestAccessUrl,
  readGuestLinkBookingId,
  verifyGuestLinkToken,
} from '../guestLink'
import {
  createGuestAccessToken,
  findGuestStayAccess,
  openGuestLink,
  verifyGuestAccessToken,
} from '../guestService'
import { db } from '@/shared/lib/db'

/** Returns only what `select` names, so a field that was never selected cannot show up. */
function mockProject(row: unknown, select: Record<string, unknown>): unknown {
  if (Array.isArray(row)) return row.map((r) => mockProject(r, select))
  const source = row as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(select).map(([key, value]) => [
      key,
      value === true ? source[key] : mockProject(source[key], (value as { select: Record<string, unknown> }).select),
    ]),
  )
}

let mockRow: Record<string, unknown> | null
jest.mock('@/shared/lib/db', () => ({
  db: {
    booking: {
      findUnique: jest.fn(async ({ select }: { select: Record<string, unknown> }) =>
        mockRow ? mockProject(mockRow, select) : null),
    },
  },
}))

const DAY = 24 * 3600_000
const booking = { id: 'b1', confirmationCode: 'RG-AAAAAA', checkOut: new Date('2027-06-14T00:00:00Z') }

beforeEach(() => {
  jest.clearAllMocks()
  mockRow = {
    ...booking,
    guestEmail: 'ana@a.com',
    status: 'CONFIRMED',
    paymentStatus: 'PAID',
    checkIn: new Date('2027-06-10T00:00:00Z'),
    messages: [],
    property: {
      checkInTime: '15:00', checkOutTime: '11:00', accessAutoSend: true, accessSendHoursBefore: 24,
      accessCode: '4321#', wifiName: 'CasaNet', wifiPassword: 'sol-e-mar', floor: '2',
      accessInstructions: 'Blue door', contactPhone: '+351900000000',
    },
  }
})

describe('guest link token', () => {
  const now = new Date('2027-06-01T00:00:00Z').getTime()

  it('opens its own booking and no other', () => {
    const token = createGuestLinkToken(booking)
    expect(readGuestLinkBookingId(token)).toBe('b1')
    expect(verifyGuestLinkToken(booking, token, now)).toBe(true)
    expect(verifyGuestLinkToken({ ...booking, id: 'b2' }, token, now)).toBe(false)
    expect(verifyGuestLinkToken({ ...booking, confirmationCode: 'RG-BBBBBB' }, token, now)).toBe(false)
  })

  it('works until five days after check-out', () => {
    const token = createGuestLinkToken(booking)
    const end = booking.checkOut.getTime() + 5 * DAY
    expect(verifyGuestLinkToken(booking, token, end)).toBe(true)
    expect(verifyGuestLinkToken(booking, token, end + 1000)).toBe(false)
  })

  it('rejects a moved expiry, a changed signature and malformed values', () => {
    const [id, exp, sig] = createGuestLinkToken(booking).split('.')
    for (const bad of [
      `${id}.${Number(exp) + 1}.${sig}`,
      `${id}.${exp}.${sig.startsWith('A') ? 'B' : 'A'}${sig.slice(1)}`,
      `${id}.${exp}`,
      `${id}.${exp}.${sig}.x`,
      `${id}.abc.${sig}`,
      '',
      undefined,
    ]) {
      expect(verifyGuestLinkToken(booking, bad, now)).toBe(false)
    }
  })

  it('has its own signing purpose: neither token passes for the other', () => {
    const [, exp, sig] = createGuestLinkToken(booking).split('.')
    expect(verifyGuestAccessToken(booking.confirmationCode, `${exp}.${sig}`, now)).toBe(false)
    const cookie = createGuestAccessToken(booking.confirmationCode, now)
    expect(verifyGuestLinkToken(booking, `b1.${cookie}`, now)).toBe(false)
    const forged = createHmac('sha256', process.env.AUTH_SECRET!)
      .update(`guest-access:${booking.confirmationCode}:${exp}`)
      .digest('base64url')
    expect(verifyGuestLinkToken(booking, `b1.${exp}.${forged}`, now)).toBe(false)
  })

  it('builds the access route path and the absolute email URL', () => {
    const token = createGuestLinkToken(booking)
    expect(guestAccessPath(booking)).toBe(`/api/guest/access?token=${token}`)
    const saved = process.env.NEXT_PUBLIC_APP_URL
    process.env.NEXT_PUBLIC_APP_URL = 'https://stay.example'
    try {
      expect(guestAccessUrl(booking)).toBe(`https://stay.example/api/guest/access?token=${token}`)
    } finally {
      process.env.NEXT_PUBLIC_APP_URL = saved
    }
  })
})

describe('openGuestLink', () => {
  const now = new Date('2027-06-01T00:00:00Z')

  it('returns the booking of a valid token', async () => {
    expect(await openGuestLink(createGuestLinkToken(booking), now)).toMatchObject({
      id: 'b1', confirmationCode: 'RG-AAAAAA', guestEmail: 'ana@a.com',
    })
  })

  it('returns null for a bare booking id without querying, and for an unknown booking', async () => {
    expect(await openGuestLink('b1', now)).toBeNull()
    expect(db.booking.findUnique).not.toHaveBeenCalled()
    const token = createGuestLinkToken(booking)
    mockRow = null
    expect(await openGuestLink(token, now)).toBeNull()
  })
})

describe('findGuestStayAccess', () => {
  const inside = new Date('2027-06-09T15:00:00Z')
  const before = new Date('2027-06-09T13:00:00Z')
  const CODES = ['4321#', 'CasaNet', 'sol-e-mar', 'Blue door', '+351900000000']
  const selects = () => JSON.stringify((db.booking.findUnique as jest.Mock).mock.calls)

  it('returns the current access details once released', async () => {
    const stay = await findGuestStayAccess('b1', inside)
    expect(stay?.release.released).toBe(true)
    expect(stay?.access).toEqual({
      accessCode: '4321#', wifiName: 'CasaNet', wifiPassword: 'sol-e-mar', floor: '2',
      accessInstructions: 'Blue door', contactPhone: '+351900000000',
    })
  })

  it.each([
    ['before the release time', {}, before],
    ['for a cancelled booking', { status: 'CANCELLED' }, inside],
    ['for a refunded booking', { paymentStatus: 'REFUNDED' }, inside],
    ['after check-out', {}, new Date('2027-06-20T00:00:00Z')],
  ])('never selects the access fields %s', async (_label, over, now) => {
    Object.assign(mockRow!, over)
    const stay = await findGuestStayAccess('b1', now)
    expect(stay?.access).toBeNull()
    for (const value of CODES) expect(JSON.stringify(stay)).not.toContain(value)
    for (const field of ['accessCode', 'wifiName', 'wifiPassword', 'accessInstructions', 'contactPhone', '"floor"']) {
      expect(selects()).not.toContain(field)
    }
  })

  it('asks only for successful access messages, and releases on one with automatic off', async () => {
    Object.assign(mockRow!.property as object, { accessAutoSend: false })
    expect((await findGuestStayAccess('b1', inside))?.release).toMatchObject({ reason: 'HOST_SENDS' })
    mockRow!.messages = [{ id: 'm1' }]
    expect((await findGuestStayAccess('b1', before))?.release.released).toBe(true)
    expect(selects()).toContain('"kind":"ACCESS_DETAILS","status":"SENT"')
  })

  it('returns null for an unknown booking', async () => {
    mockRow = null
    expect(await findGuestStayAccess('nope', inside)).toBeNull()
  })
})
