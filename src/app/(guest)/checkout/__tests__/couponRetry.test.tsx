/** @jest-environment node */
import CheckoutPage from '../page'
import { hooks, reset, settle, textOf, type Node } from '@/domains/pricing/components/__tests__/hookRenderer'

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (initial: unknown) => hooks.useState(initial),
  useRef: (initial: unknown) => hooks.useRef(initial),
  useEffect: (effect: () => unknown, deps?: unknown[]) => hooks.useEffect(effect, deps),
  Suspense: ({ children }: { children: unknown }) => children,
}))
const mockT = (key: string, vars?: { total?: string }) => (vars?.total ? `${key} ${vars.total}` : key)
const mockRouter = { push: jest.fn(), replace: jest.fn() }
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => mockT }))
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams('bookingId=b1'),
}))
jest.mock('next/link', () => ({ __esModule: true, default: 'a' }))
jest.mock('next/image', () => ({ __esModule: true, default: 'img' }))
jest.mock('lucide-react', () => ({ Check: 'i', Lock: 'i', Shield: 'i', Tag: 'i', X: 'i' }))
jest.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve(null) }))
const mockConfirmCardPayment = jest.fn()
jest.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: unknown }) => children,
  CardElement: 'card-element',
  useStripe: () => ({ confirmCardPayment: mockConfirmCardPayment }),
  useElements: () => ({ getElement: () => ({}) }),
}))

let storedDiscount = 0
let calls: string[] = []

const booking = () => ({
  id: 'b1', guestName: 'Ana A.', guestEmail: 'an***@a.com', guestPhone: null, guestCount: 2, adults: 2,
  children: 0, checkIn: '2027-06-01T00:00:00.000Z', checkOut: '2027-06-08T00:00:00.000Z', nights: 7,
  pricePerNight: 100, cleaningFee: 30, securityDeposit: 40, totalPrice: 770, discountAmount: storedDiscount,
  currency: 'EUR', status: 'PENDING', paymentStatus: 'UNPAID', expiresAt: null, room: null,
  property: { id: 'p1', title: 'Casa', slug: 'casa', city: 'Lisboa', country: 'PT', cancellationPolicy: 'FLEXIBLE', images: [] },
})

beforeEach(() => {
  storedDiscount = 0
  calls = []
  mockConfirmCardPayment.mockReset().mockResolvedValue({ error: { message: 'card declined' } })
  Object.assign(global, { window: { location: { origin: 'http://localhost' } } })
  global.fetch = jest.fn(async (url: string) => {
    calls.push(url)
    const data =
      url === '/api/checkout/booking/b1' ? booking()
        : url === '/api/checkout' ? { clientSecret: 'pi_1_secret_x', paymentIntentId: 'pi_1' }
          : url === '/api/coupons/validate' ? { valid: true, discount: 690, finalPrice: 80 }
            : url === '/api/coupons/apply' ? ((storedDiscount = 690), { discount: 690 })
              : null
    return { ok: true, json: async () => ({ data, error: null }) }
  }) as unknown as typeof fetch
})

const page = { type: CheckoutPage, props: {}, key: null } as unknown as Node
const view = () => settle(page)
const find = (tree: Node[], match: (node: Node) => boolean) => {
  const node = tree.find(match)
  if (!node) throw new Error('element not found')
  return node
}
const act = (node: Node, handler: string, ...args: unknown[]) =>
  (node.props[handler] as (...a: unknown[]) => unknown)(...args)
const input = (type: string) => (node: Node) => node.type === 'input' && node.props.type === type
const payButton = (tree: Node[]) => find(tree, (n) => n.type === 'button' && textOf(n).startsWith('confirmPay'))
const count = (url: string) => calls.filter((called) => called === url).length

async function readyToPay() {
  act(find(await view(), (n) => n.type === 'card-element'), 'onChange', { complete: true })
  act(find(await view(), input('checkbox')), 'onChange', { target: { checked: true } })
}

async function pay() {
  await act(payButton(await view()), 'onClick')
}

describe('checkout coupon retry after a declined card', () => {
  beforeEach(reset)

  it('applies the coupon once and keeps charging the discounted amount', async () => {
    act(find(await view(), input('text')), 'onChange', { target: { value: 'save' } })
    await act(find(await view(), (n) => n.type === 'button' && textOf(n) === 'couponApply'), 'onClick')
    await readyToPay()

    await pay()
    let tree = await view()
    expect(tree.map(textOf)).toContain('card declined')
    expect(textOf(payButton(tree))).toBe('confirmPay €80.00')
    expect(tree.some(input('text'))).toBe(false)

    await pay()
    tree = await view()
    expect(count('/api/coupons/apply')).toBe(1)
    expect(mockConfirmCardPayment).toHaveBeenCalledTimes(2)
    expect(textOf(payButton(tree))).toBe('confirmPay €80.00')
  })

  it('after a reload shows the amount with the stored discount and offers no second coupon', async () => {
    storedDiscount = 690
    const tree = await view()
    expect(textOf(payButton(tree))).toBe('confirmPay €80.00')
    expect(tree.some(input('text'))).toBe(false)
  })

  it('asks /api/pricing for calendar days, not timestamps', async () => {
    await view()
    expect(calls).toContain('/api/pricing?propertyId=p1&checkIn=2027-06-01&checkOut=2027-06-08')
  })
})

describe('checkout of a booking that can no longer be paid (S3)', () => {
  beforeEach(reset)

  it('a reload of an expired checkout explains it and offers to book again, with no spinner', async () => {
    global.fetch = jest.fn(async () => ({
      status: 404, ok: false, json: async () => ({ data: null, error: 'Booking not found.' }),
    })) as unknown as typeof fetch

    const text = (await view()).map(textOf)

    expect(text).toContain('notPayable')
    expect(text).toContain('bookAgain')
    expect(text).not.toContain('loadingBooking')
  })

  it('a hold that expires between load and payment start shows the same message', async () => {
    const answers = global.fetch
    global.fetch = jest.fn(async (url: string) =>
      url === '/api/checkout'
        ? { ok: false, json: async () => ({ data: null, error: 'x', code: 'BOOKING_NOT_PAYABLE' }) }
        : answers(url),
    ) as unknown as typeof fetch

    await view()
    const text = (await view()).map(textOf)

    expect(text).toContain('notPayable')
    expect(text).not.toContain('preparingPayment')
  })
})

describe('test card hint (S10)', () => {
  const saved = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  beforeEach(reset)
  afterAll(() => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = saved
  })

  it.each([
    ['pk_test_abc', true],
    ['pk_live_abc', false],
    ['', false],
  ])('with publishable key "%s" shown is %s', async (key, shown) => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = key
    const tree = await view()
    expect(tree.some((n) => n.type === 'card-element')).toBe(true)
    expect(tree.map(textOf).join(' ').includes('4242 4242 4242 4242')).toBe(shown)
  })
})

describe('checkout leaves for the confirmation with a full page load', () => {
  beforeEach(reset)

  it('does not carry this document, and any script in it, to the confirmation', async () => {
    const assign = jest.fn()
    Object.assign(window.location, { assign, replace: jest.fn() })
    mockConfirmCardPayment.mockResolvedValue({})
    mockRouter.push.mockClear()
    await readyToPay()
    await pay()

    expect(assign).toHaveBeenCalledWith(
      '/confirmacion?bookingId=b1&payment_intent=pi_1&payment_intent_client_secret=pi_1_secret_x',
    )
    expect(mockRouter.push).not.toHaveBeenCalled()
  })
})
