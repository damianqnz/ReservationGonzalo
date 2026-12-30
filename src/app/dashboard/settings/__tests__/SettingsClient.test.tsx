import SettingsClient from '../SettingsClient'
import { hooks, reset, settle, textOf, type Node } from '@/domains/pricing/components/__tests__/hookRenderer'

jest.mock('react', () => ({ ...jest.requireActual('react'), useState: (v: unknown) => hooks.useState(v) }))
jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
jest.mock('sileo', () => ({ sileo: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/shared/components/ui/ToggleSwitch', () => ({ __esModule: true, default: 'x-toggle' }))

const sileo = () => jest.requireMock('sileo').sileo as { success: jest.Mock; error: jest.Mock }
const fetchMock = jest.fn()
const view = () =>
  settle(
    <SettingsClient
      user={{ name: 'Ana', email: 'ana@x.pt', image: null, createdAt: new Date('2026-01-01') }}
      initialEmailNotifications
      initialMaintenance={false}
    /> as Node,
  )
const rename = async (value: string) => {
  const input = (await view()).find((n) => n.props.id === 'settings-name')!
  ;(input.props.onChange as (e: unknown) => void)({ target: { value } })
}
const save = async () => {
  const button = (await view()).find((n) => n.type === 'button' && textOf(n) === 'saveSettings')!
  ;(button.props.onClick as () => void)()
  await view()
}

beforeEach(() => {
  reset()
  sileo().success.mockClear()
  sileo().error.mockClear()
  fetchMock.mockReset()
  global.fetch = fetchMock
})

describe('settings save', () => {
  it('reports success through the toast', async () => {
    fetchMock.mockResolvedValue({ ok: true })
    await rename('Bea')
    await save()
    expect(sileo().success).toHaveBeenCalledWith({ title: 'saved' })
    expect(sileo().error).not.toHaveBeenCalled()
  })

  it('reports a failed request through the toast and keeps the change unsaved', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) })
    await rename('Bea')
    await save()
    expect(sileo().error).toHaveBeenCalledWith({ title: 'saveError' })
    expect(sileo().success).not.toHaveBeenCalled()
    expect((await view()).some((n) => n.type === 'button' && textOf(n) === 'saveSettings')).toBe(true)
  })

  it('refuses an empty name through the toast without any request', async () => {
    await rename('   ')
    await save()
    expect(sileo().error).toHaveBeenCalledWith({ title: 'nameRequired' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
