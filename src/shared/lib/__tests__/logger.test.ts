import { logError } from '../logger'

let spy: jest.SpyInstance

beforeEach(() => {
  spy = jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => spy.mockRestore())

/** The single structured line written to console.error. */
function logged(): Record<string, unknown> {
  expect(spy).toHaveBeenCalledTimes(1)
  const [line] = spy.mock.calls[0]
  expect(typeof line).toBe('string')
  return JSON.parse(line as string)
}

describe('logError (S30)', () => {
  it('writes one JSON line with level, scope, message, error name, stack and context', () => {
    const error = new TypeError('boom')
    logError('payments/webhook', error, { bookingId: 'b1' })

    expect(logged()).toEqual({
      level: 'error',
      scope: 'payments/webhook',
      message: 'boom',
      name: 'TypeError',
      stack: error.stack,
      context: { bookingId: 'b1' },
    })
  })

  it('accepts non-Error values (string, object) and keeps their text as the message', () => {
    logError('a', 'plain string')
    expect(logged()).toMatchObject({ scope: 'a', message: 'plain string' })

    spy.mockClear()
    logError('b', { code: 'E_X' })
    expect(logged()).toMatchObject({ scope: 'b', message: JSON.stringify({ code: 'E_X' }) })
  })

  it('omits context when none is given', () => {
    logError('c', new Error('x'))
    expect(logged()).not.toHaveProperty('context')
  })

  it('never throws, even when the context cannot be serialised', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular

    expect(() => logError('d', new Error('x'), circular)).not.toThrow()
    expect(spy).toHaveBeenCalledTimes(1)
  })
})
