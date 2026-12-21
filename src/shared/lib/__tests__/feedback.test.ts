import { assertOk, copyText, errorMessage } from '../feedback'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('assertOk (S22)', () => {
  it('returns the parsed body of a 2xx response', async () => {
    await expect(assertOk(json(200, { data: { id: 1 }, error: null }), 'fallback')).resolves.toEqual({
      data: { id: 1 },
      error: null,
    })
  })

  it('throws the server error string on a non-2xx response', async () => {
    await expect(assertOk(json(409, { data: null, error: 'Already checked in' }), 'fallback')).rejects.toThrow(
      'Already checked in',
    )
  })

  it('throws the fallback when the error is not a string (validation details)', async () => {
    await expect(assertOk(json(400, { data: null, error: { name: ['bad'] } }), 'fallback')).rejects.toThrow('fallback')
  })

  it('throws the fallback when the failing body is not JSON', async () => {
    await expect(assertOk(new Response('<html>', { status: 502 }), 'fallback')).rejects.toThrow('fallback')
  })

  it('throws on a 200 that carries an error string', async () => {
    await expect(assertOk(json(200, { data: null, error: 'Nope' }), 'fallback')).rejects.toThrow('Nope')
  })

  it('returns null for an empty 2xx body', async () => {
    await expect(assertOk(new Response(null, { status: 204 }), 'fallback')).resolves.toBeNull()
  })
})

describe('errorMessage', () => {
  it('uses Error.message, otherwise the fallback', () => {
    expect(errorMessage(new Error('boom'), 'fallback')).toBe('boom')
    expect(errorMessage(new Error(''), 'fallback')).toBe('fallback')
    expect(errorMessage('weird', 'fallback')).toBe('fallback')
    expect(errorMessage(undefined, 'fallback')).toBe('fallback')
  })
})

describe('copyText (S22 clipboard rejection)', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else Reflect.deleteProperty(globalThis, 'navigator')
  })
  const setNavigator = (value: unknown) =>
    Object.defineProperty(globalThis, 'navigator', { value, configurable: true })

  it('resolves true when the clipboard accepts the text', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined)
    setNavigator({ clipboard: { writeText } })
    await expect(copyText('https://x/y.ics')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('https://x/y.ics')
  })

  it('resolves false when the clipboard rejects (permission denied)', async () => {
    setNavigator({ clipboard: { writeText: jest.fn().mockRejectedValue(new Error('denied')) } })
    await expect(copyText('x')).resolves.toBe(false)
  })

  it('resolves false when the clipboard API is unavailable', async () => {
    setNavigator({})
    await expect(copyText('x')).resolves.toBe(false)
  })
})
