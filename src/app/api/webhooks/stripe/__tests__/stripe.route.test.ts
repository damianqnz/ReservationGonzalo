import { NextRequest } from 'next/server'
import { maxDuration, POST } from '../route'
import { processStripeEvent } from '@/domains/payment/services/paymentService'

const constructEvent = jest.fn()
jest.mock('stripe', () => jest.fn())
jest.mock('@/domains/payment/services/paymentService', () => ({ processStripeEvent: jest.fn() }))

const mockProcess = processStripeEvent as jest.Mock

function post(signature: string | null = 'sig') {
  return POST(
    new NextRequest('http://localhost/api/webhooks/stripe', {
      method: 'POST',
      headers: signature ? { 'stripe-signature': signature } : {},
      body: '{"id":"evt_1"}',
    }),
  )
}

beforeEach(() => {
  jest.resetAllMocks()
  jest.spyOn(console, 'error').mockImplementation(() => {})
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x'
  ;(jest.requireMock('stripe') as jest.Mock).mockImplementation(() => ({ webhooks: { constructEvent } }))
})

describe('POST /api/webhooks/stripe', () => {
  it('allows time for the invoicing run that follows the answer', () => {
    expect(maxDuration).toBe(150)
  })

  it('rejects an invalid signature with 400 and processes nothing', async () => {
    constructEvent.mockImplementation(() => {
      throw new Error('bad signature')
    })
    const res = await post()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ data: null, error: 'Invalid signature.' })
    expect(mockProcess).not.toHaveBeenCalled()
  })

  it('processes a verified event and acknowledges with 200', async () => {
    const event = { id: 'evt_1', type: 'payment_intent.succeeded' }
    constructEvent.mockReturnValue(event)
    mockProcess.mockResolvedValue(undefined)

    const res = await post()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { received: true }, error: null })
    expect(mockProcess).toHaveBeenCalledWith(event)
  })

  it('answers 500 when processing fails so Stripe retries (the event was not recorded)', async () => {
    constructEvent.mockReturnValue({ id: 'evt_1', type: 'payment_intent.succeeded' })
    mockProcess.mockRejectedValue(new Error('db down'))

    const res = await post()

    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ data: null, error: 'Webhook processing failed.' })
  })
})
