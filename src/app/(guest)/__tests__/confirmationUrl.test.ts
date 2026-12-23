import { confirmationUrl } from '../checkout/confirmationUrl'

describe('confirmationUrl', () => {
  it('carries payment_intent and the client secret for a paid booking', () => {
    const secret = 'pi_3abc_secret_XyZ123'
    expect(confirmationUrl('b1', secret)).toBe(
      '/confirmacion?bookingId=b1&payment_intent=pi_3abc&payment_intent_client_secret=pi_3abc_secret_XyZ123',
    )
  })

  it('derives payment_intent from the id inside the secret', () => {
    const url = new URL(confirmationUrl('b1', 'pi_9_secret_k'), 'http://x')
    expect(url.searchParams.get('payment_intent')).toBe('pi_9')
    expect(url.searchParams.get('payment_intent_client_secret')).toBe('pi_9_secret_k')
  })

  it('encodes the secret and the booking id', () => {
    const secret = 'pi_1_secret_a&b=c d/é'
    const url = confirmationUrl('b 1&x', secret)
    expect(url).toContain(`payment_intent_client_secret=${encodeURIComponent(secret)}`)
    expect(url).toContain('bookingId=b%201%26x')
    const params = new URL(url, 'http://x').searchParams
    expect(params.get('payment_intent_client_secret')).toBe(secret)
    expect(params.get('bookingId')).toBe('b 1&x')
  })

  it('builds the proof-less URL for a free booking', () => {
    expect(confirmationUrl('b1')).toBe('/confirmacion?bookingId=b1')
    expect(confirmationUrl('b1', null)).toBe('/confirmacion?bookingId=b1')
  })
})
