import { patchReservation } from '../reservationsApi'

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }))

describe('patchReservation (S22)', () => {
  it('PATCHes the reservation with a JSON body and resolves on success', async () => {
    reply(200, { data: { id: 'b1' }, error: null })
    await expect(patchReservation('b1', { action: 'checkin' }, 'fallback')).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledWith('/api/reservations/b1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'checkin' }),
    })
  })

  it('rejects with the server message when the request fails', async () => {
    reply(403, { data: null, error: 'Forbidden' })
    await expect(patchReservation('b1', { status: 'CANCELLED' }, 'fallback')).rejects.toThrow('Forbidden')
  })

  it('rejects with the fallback when the failure has no message', async () => {
    reply(500, { data: null, error: null })
    await expect(patchReservation('b1', { action: 'checkout' }, 'fallback')).rejects.toThrow('fallback')
  })

  it('keeps the server error code so the caller can translate it', async () => {
    reply(409, { data: null, error: 'Payment already in progress or completed', code: 'PAYMENT_IN_PROGRESS' })
    await expect(patchReservation('b1', { status: 'CANCELLED' }, 'fallback')).rejects.toMatchObject({
      code: 'PAYMENT_IN_PROGRESS',
    })
  })

  it('propagates network errors', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'))
    await expect(patchReservation('b1', { action: 'checkin' }, 'fallback')).rejects.toThrow('offline')
  })
})
