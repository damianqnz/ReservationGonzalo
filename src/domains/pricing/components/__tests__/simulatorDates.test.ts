import PricingClient from '../PricingClient'
import { hooks, reset, settle, type Node } from './hookRenderer'

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (initial: unknown) => hooks.useState(initial),
}))
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
jest.mock('@/shared/components/ui/ToggleSwitch', () => ({ __esModule: true, default: 'toggle' }))
jest.mock('next/link', () => ({ __esModule: true, default: 'a' }))

it('the price simulator asks /api/pricing for calendar days', async () => {
  reset()
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({ data: null, error: 'x' }) })) as unknown as typeof fetch
  const page = {
    type: PricingClient,
    key: null,
    props: {
      propertyId: 'p1', propertyTitle: 'Casa', basePrice: 100,
      initialRooms: [], initialSeasonalPrices: [], initialPricingRules: [],
    },
  } as unknown as Node
  const change = async (id: string, value: string) => {
    const field = (await settle(page)).find((n) => n.props.id === id)!
    expect(field.props.type).toBe('date') // a date input only ever yields YYYY-MM-DD
    ;(field.props.onChange as (e: unknown) => void)({ target: { value } })
  }
  await change('pricingclient-7', '2027-06-01')
  await change('pricingclient-8', '2027-06-08')
  const form = (await settle(page)).filter((n) => n.type === 'form').at(-1)!
  await (form.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault: () => {} })
  expect(global.fetch).toHaveBeenCalledWith('/api/pricing?propertyId=p1&checkIn=2027-06-01&checkOut=2027-06-08')
})
