import { requestAccessEmail } from '../accessApi'

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock
})
const answer = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue({ ok: status < 400, status, json: async () => body })

describe('requestAccessEmail', () => {
  it('posts the booking and returns when it was sent', async () => {
    answer(200, { data: { sent: true, sentAt: '2027-06-01T10:00:00.000Z' }, error: null })
    expect(await requestAccessEmail('b1', true)).toEqual({ ok: true, sentAt: '2027-06-01T10:00:00.000Z' })
    expect(fetchMock).toHaveBeenCalledWith('/api/emails/checkin', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ bookingId: 'b1', confirmUnpaid: true }),
    }))
  })

  it.each([
    [409, { code: 'MISSING_DATA' }, { ok: false, code: 'MISSING_DATA', reason: null }],
    [502, { code: 'SEND_FAILED', reason: 'RATE_LIMITED' }, { ok: false, code: 'SEND_FAILED', reason: 'RATE_LIMITED' }],
    [500, { error: 'boom' }, { ok: false, code: 'UNEXPECTED', reason: null }],
  ])('reports a %i refusal', async (status, body, expected) => {
    answer(status, body)
    expect(await requestAccessEmail('b1', false)).toEqual(expected)
  })

  it('reports a network error', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    expect(await requestAccessEmail('b1', false)).toEqual({ ok: false, code: 'UNEXPECTED', reason: null })
  })
})
