import { fetchAnalytics, fetchClients } from '../dashboardApi'

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})
const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }))

const stats = { total: 1, marketing: 1, topCountry: 'PT', avgSpent: 100 }

describe('fetchClients (S22, S24)', () => {
  it('returns clients, total and the server-side stats', async () => {
    reply(200, { data: { clients: [{ guestEmail: 'a@a.com' }], total: 41, stats }, error: null })
    const res = await fetchClients('search=a', 'fallback')
    expect(fetchMock).toHaveBeenCalledWith('/api/dashboard/clients?search=a')
    expect(res).toEqual({ clients: [{ guestEmail: 'a@a.com' }], total: 41, stats })
  })

  it('rejects instead of returning data when the request fails', async () => {
    reply(500, { data: null, error: 'An unexpected error occurred.' })
    await expect(fetchClients('', 'fallback')).rejects.toThrow('An unexpected error occurred.')
  })

  it('rejects on a malformed success payload', async () => {
    reply(200, { data: { clients: 'nope' }, error: null })
    await expect(fetchClients('', 'fallback')).rejects.toThrow('fallback')
  })
})

describe('fetchAnalytics (S22)', () => {
  it('returns the analytics payload', async () => {
    reply(200, { data: { yearTotals: {} }, error: null })
    await expect(fetchAnalytics(new URLSearchParams({ year: '2026' }), 'fallback')).resolves.toEqual({ yearTotals: {} })
    expect(fetchMock).toHaveBeenCalledWith('/api/dashboard/analytics?year=2026')
  })

  it('rejects on a non-ok response', async () => {
    reply(400, { data: null, error: 'Parâmetros inválidos' })
    await expect(fetchAnalytics(new URLSearchParams(), 'fallback')).rejects.toThrow('Parâmetros inválidos')
  })

  it('rejects when data is missing', async () => {
    reply(200, { data: null, error: null })
    await expect(fetchAnalytics(new URLSearchParams(), 'fallback')).rejects.toThrow('fallback')
  })
})

describe('fetchAnalyticsExport (S27)', () => {
  it('returns the CSV blob and the filename of the attachment', async () => {
    fetchMock.mockResolvedValue(
      new Response('a,b\r\n', {
        status: 200,
        headers: { 'Content-Disposition': 'attachment; filename="analytics-2026.csv"' },
      }),
    )
    const { fetchAnalyticsExport } = await import('../dashboardApi')
    const res = await fetchAnalyticsExport(new URLSearchParams({ year: '2026' }), 'fallback')
    expect(fetchMock).toHaveBeenCalledWith('/api/dashboard/analytics/export?year=2026')
    expect(res.filename).toBe('analytics-2026.csv')
    expect(await res.blob.text()).toBe('a,b\r\n')
  })

  it('rejects with the server message on a non-ok response', async () => {
    reply(403, { data: null, error: 'Forbidden.' })
    const { fetchAnalyticsExport } = await import('../dashboardApi')
    await expect(fetchAnalyticsExport(new URLSearchParams(), 'fallback')).rejects.toThrow('Forbidden.')
  })
})
