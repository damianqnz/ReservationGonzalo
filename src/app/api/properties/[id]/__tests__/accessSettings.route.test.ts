import { NextRequest } from 'next/server'
import { PATCH } from '../route'
import { auth } from '@/shared/lib/auth'
import { updateProperty } from '@/domains/property/services/propertyService'
import { sendAccessIfDue } from '@/domains/notification/services/guestMessageService'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/domains/property/services/propertyService', () => ({ updateProperty: jest.fn() }))
jest.mock('@/domains/notification/services/guestMessageService', () => ({ sendAccessIfDue: jest.fn() }))

const mockUpdate = updateProperty as jest.Mock
const patch = (body: unknown) =>
  PATCH(new NextRequest('http://localhost/api/properties/p1', { method: 'PATCH', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: 'p1' }),
  })

beforeEach(() => {
  jest.clearAllMocks()
  ;(auth as unknown as jest.Mock).mockResolvedValue({ user: { id: 'o1', role: 'OWNER' } })
  mockUpdate.mockResolvedValue({ data: { id: 'p1' }, error: null })
})

describe('PATCH /api/properties/[id] — access settings', () => {
  it('stores the automatic switch and the hours, then sends what is now due', async () => {
    expect((await patch({ accessAutoSend: false, accessSendHoursBefore: 48 })).status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith('p1', { accessAutoSend: false, accessSendHoursBefore: 48 }, 'o1', 'OWNER')
    expect(sendAccessIfDue).toHaveBeenCalledWith({ propertyId: 'p1', deadline: expect.any(Number) })
  })

  it('sends what is due when missing access data is saved', async () => {
    await patch({ accessCode: '1234' })
    expect(sendAccessIfDue).toHaveBeenCalledTimes(1)
  })

  it.each([0, 169, 1.5, '24'])('refuses %p hours before, changing nothing', async (hours) => {
    expect((await patch({ accessSendHoursBefore: hours })).status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('does not send for unrelated changes or a refused save', async () => {
    await patch({ title: 'New title' })
    mockUpdate.mockResolvedValue({ data: null, error: 'Forbidden.', status: 403 })
    expect((await patch({ accessCode: '1234' })).status).toBe(403)
    expect(sendAccessIfDue).not.toHaveBeenCalled()
  })
})
