import { NextRequest } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { POST } from '../route'
import { createManualBooking } from '@/domains/booking/services/reservationService'
import { createNotification } from '@/domains/notification/services/notificationService'
import { sendAccessIfDue } from '@/domains/notification/services/guestMessageService'
import { seedTwoOwners, owner1, admin, guest } from '@/shared/lib/__tests__/helpers/fixtures'

jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))
jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/domains/booking/services/reservationService', () => ({ createManualBooking: jest.fn() }))
jest.mock('@/domains/notification/services/notificationService', () => ({ createNotification: jest.fn() }))

const mockAuth = auth as unknown as jest.Mock
const mockCreate = createManualBooking as jest.Mock
const mockNotify = createNotification as jest.Mock

const valid = {
  propertyId: 'p1',
  guestName: 'Maria Silva',
  guestEmail: 'maria@example.com',
  guestCount: 2,
  checkIn: '2026-08-01',
  checkOut: '2026-08-04',
  pricePerNight: 80,
  paymentStatus: 'PAID',
}

function post(body: unknown = valid) {
  return POST(
    new NextRequest('http://localhost/api/reservations/manual', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  seedTwoOwners()
  jest.clearAllMocks()
  mockAuth.mockReset()
  mockCreate.mockReset()
  mockNotify.mockReset()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  mockCreate.mockResolvedValue({ id: 'new1', confirmationCode: 'RG-MANUAL' })
  mockNotify.mockResolvedValue(null)
})

describe('POST /api/reservations/manual — auth', () => {
  it('401 without a session, nothing created', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await post()
    expect(res.status).toBe(401)
    expect((await res.json()).data).toBeNull()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('403 for a guest, nothing created', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    const res = await post()
    expect(res.status).toBe(403)
    expect(mockCreate).not.toHaveBeenCalled()
  })
})

describe('POST /api/reservations/manual — validation and ownership', () => {
  it('400 on invalid JSON and on a body that fails the schema, nothing created', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await post('{nope')).status).toBe(400)
    const res = await post({ ...valid, guestEmail: 'not-an-email' })
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('404 for an unknown property', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post({ ...valid, propertyId: 'nope' })
    expect(res.status).toBe(404)
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('403 when an OWNER books a property of another owner, nothing created or notified', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post({ ...valid, propertyId: 'p2' })
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ data: null, error: 'Forbidden.' })
    expect(mockCreate).not.toHaveBeenCalled()
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('an OWNER creates a manual booking on their own property (201)', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post()
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ data: { id: 'new1', confirmationCode: 'RG-MANUAL' }, error: null })
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: 'p1',
        checkIn: new Date('2026-08-01'),
        checkOut: new Date('2026-08-04'),
      }),
    )
    expect(mockNotify).toHaveBeenCalledTimes(1)
  })

  it('an ADMIN may book any property', async () => {
    mockAuth.mockResolvedValue({ user: admin })
    expect((await post({ ...valid, propertyId: 'p2' })).status).toBe(201)
  })

  it('forwards adults and children to the manual booking service (S5)', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post({ ...valid, adults: 2, children: 1, guestCount: 3 })
    expect(res.status).toBe(201)
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ adults: 2, children: 1, guestCount: 3 }),
    )
  })

  it('rejects a guestCount that is not adults + children with 400, creating nothing', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const res = await post({ ...valid, adults: 2, children: 1, guestCount: 2 })
    expect(res.status).toBe(400)
    expect((await res.json()).data).toBeNull()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('answers a clean 400 when the property does not accept children, notifying nobody', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockCreate.mockRejectedValue(
      Object.assign(new Error('Esta propriedade não aceita crianças.'), {
        code: 'CHILDREN_NOT_ALLOWED',
        status: 400,
      }),
    )
    const res = await post({ ...valid, adults: 1, children: 1, guestCount: 2 })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ data: null, error: 'Esta propriedade não aceita crianças.' })
    expect(mockNotify).not.toHaveBeenCalled()
  })
})

describe('POST /api/reservations/manual — failures', () => {
  it('a notification failure is reported via logError but the booking still answers 201', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockNotify.mockRejectedValue(new Error('notify down'))

    const res = await post()

    expect(res.status).toBe(201)
    expect((await res.json()).data).toEqual({ id: 'new1', confirmationCode: 'RG-MANUAL' })
    const logged = (console.error as jest.Mock).mock.calls.map(([line]) => JSON.parse(line as string))
    expect(logged).toEqual([
      expect.objectContaining({
        scope: 'reservations/manual/POST notify',
        message: 'notify down',
        context: { bookingId: 'new1' },
      }),
    ])
  })

  it.each([
    ['Sem disponibilidade nessas datas', 409],
    ['A data de check-out deve ser posterior', 400],
  ])('maps the service error "%s" to %i', async (message, status) => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockCreate.mockRejectedValue(new Error(message))
    const res = await post()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ data: null, error: message })
    expect(mockNotify).not.toHaveBeenCalled()
  })

  it('maps a rule-conflict error to a clean 409/400 never a 500', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockCreate.mockRejectedValue(
      Object.assign(new Error('É necessário selecionar um quarto.'), {
        code: 'ROOM_REQUIRED',
        status: 400,
      }),
    )
    const res = await post()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ data: null, error: 'É necessário selecionar um quarto.' })
    expect(mockNotify).not.toHaveBeenCalled()

    mockCreate.mockRejectedValue(
      Object.assign(new Error('Não há disponibilidade para as datas selecionadas.'), {
        code: 'UNAVAILABLE',
        status: 409,
      }),
    )
    const conflict = await post()
    expect(conflict.status).toBe(409)
    expect(await conflict.json()).toEqual({
      data: null,
      error: 'Não há disponibilidade para as datas selecionadas.',
    })
  })

  it('an unexpected failure answers 500 with a generic message and logs it', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    mockCreate.mockRejectedValue(new Error('db exploded'))
    const res = await post()
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'An unexpected error occurred.' })
    const logged = (console.error as jest.Mock).mock.calls.map(([line]) => JSON.parse(line as string))
    expect(logged[0]).toMatchObject({ scope: 'reservations/manual/POST', message: 'db exploded' })
  })
})

describe('POST /api/reservations/manual — access details', () => {
  it('sends them right away when the new paid booking is already inside the window', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await post()).status).toBe(201)
    expect(sendAccessIfDue).toHaveBeenCalledWith({ bookingIds: ['new1'] })
  })
})
