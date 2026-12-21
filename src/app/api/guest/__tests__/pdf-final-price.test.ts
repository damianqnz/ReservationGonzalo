import { NextRequest } from 'next/server'
import { GET as pdf } from '@/app/api/guest/bookings/[id]/pdf/route'
import { createGuestAccessToken, guestAccessCookieName } from '@/domains/booking/services/guestService'
import { seedTwoOwners } from '@/shared/lib/__tests__/helpers/fixtures'
import { db, tables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/rateLimiter', () => ({ checkRateLimit: jest.fn(async () => true) }))

// jsPDF stand-in that records every drawn string, so the PDF content can be asserted
const drawn: string[] = []
jest.mock('jspdf', () => ({
  jsPDF: class {
    text(value: string) {
      drawn.push(value)
    }
    output() {
      return new ArrayBuffer(8)
    }
    setDrawColor() {}
    line() {}
    setFontSize() {}
    setFont() {}
    setTextColor() {}
  },
}))

void db

async function render(overrides: Record<string, unknown>): Promise<string[]> {
  tables.booking[0] = {
    ...tables.booking[0],
    checkOut: new Date('2026-05-03T00:00:00Z'),
    nights: 2,
    pricePerNight: 50,
    cleaningFee: 0,
    securityDeposit: 0,
    currency: 'EUR',
    paymentStatus: 'PAID',
    guestCount: 2,
    totalPrice: 100,
    discountAmount: null,
    ...overrides,
  }
  drawn.length = 0
  const cookie = `${guestAccessCookieName('RG-AAAAAA')}=${createGuestAccessToken('RG-AAAAAA')}`
  const res = await pdf(
    new NextRequest('http://localhost/api/guest/bookings/b1/pdf?code=RG-AAAAAA', { headers: { cookie } }),
    { params: Promise.resolve({ id: 'b1' }) },
  )
  expect(res.status).toBe(200)
  return [...drawn]
}

const numeric = (s: string) => s.replace(/[^\d,.-]/g, '')

beforeAll(() => {
  process.env.AUTH_SECRET = 'test-secret-for-guest-access'
})

beforeEach(() => {
  seedTwoOwners()
})

describe('GET /api/guest/bookings/[id]/pdf — final price (S4)', () => {
  it('prints total − discount as "Total pago" and the discount line when discountAmount > 0', async () => {
    const lines = await render({ totalPrice: 100, discountAmount: 30 })

    expect(lines).toContain('Desconto')
    expect(lines.some((l) => l.startsWith('-') && numeric(l) === '-30,00')).toBe(true)
    const total = lines.find((l) => l.endsWith(' EUR'))
    expect(total).toBeDefined()
    expect(numeric(total!.replace(/ EUR$/, ''))).toBe('70,00')
  })

  it('prints a zero total for a 100% discount and never a negative one', async () => {
    const lines = await render({ totalPrice: 100, discountAmount: 150 })
    const total = lines.find((l) => l.endsWith(' EUR'))
    expect(numeric(total!.replace(/ EUR$/, ''))).toBe('0,00')
  })

  it('without a discount: no discount line and the total is unchanged (preserved)', async () => {
    const lines = await render({ totalPrice: 100, discountAmount: null })
    expect(lines).not.toContain('Desconto')
    const total = lines.find((l) => l.endsWith(' EUR'))
    expect(numeric(total!.replace(/ EUR$/, ''))).toBe('100,00')
  })
})
