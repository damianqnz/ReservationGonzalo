import type { ReactElement, ReactNode } from 'react'

const mockRefresh = jest.fn()

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: mockRefresh, back: jest.fn() }),
}))

jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (namespace?: string) => (key: string) =>
    namespace ? `${namespace}.${key}` : key,
}))

let mockHookIndex = 0
const mockHookState: unknown[] = []
let mockTransitionPending = false

function mockUseState<T>(initial: T | (() => T)): [T, (value: T | ((previous: T) => T)) => void] {
  const index = mockHookIndex++
  if (!(index in mockHookState)) {
    mockHookState[index] =
      typeof initial === 'function' ? (initial as () => T)() : initial
  }
  const setState = (value: T | ((previous: T) => T)) => {
    const previous = mockHookState[index] as T
    mockHookState[index] =
      typeof value === 'function' ? (value as (prev: T) => T)(previous) : value
  }
  return [mockHookState[index] as T, setState]
}

function mockUseTransition(): [boolean, (action: () => void) => void] {
  mockHookIndex++
  return [
    mockTransitionPending,
    (action: () => void) => {
      mockTransitionPending = true
      action()
    },
  ]
}

jest.mock('react', () => {
  const actual = jest.requireActual('react')
  return {
    ...actual,
    useState: (initial: unknown) => mockUseState(initial),
    useTransition: () => mockUseTransition(),
  }
})

import PropertyStatusButton from '@/domains/property/components/PropertyStatusButton'

type ButtonProps = {
  disabled?: boolean
  onClick?: () => void
  children?: ReactNode
}

function renderButton(status: string): ReactElement<{ children?: ReactNode }> {
  mockHookIndex = 0
  return PropertyStatusButton({ propertyId: 'prop-1', status }) as ReactElement<{
    children?: ReactNode
  }>
}

function getButton(element: ReactElement<{ children?: ReactNode }>): ReactElement<ButtonProps> {
  const children = element.props.children
  const first = Array.isArray(children) ? children[0] : children
  return first as ReactElement<ButtonProps>
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && typeof node === 'object' && 'props' in node) {
    const props = (node as ReactElement<{ children?: ReactNode }>).props
    return textOf(props.children)
  }
  return ''
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('PropertyStatusButton (S5)', () => {
  const fetchMock = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    mockHookIndex = 0
    mockHookState.length = 0
    mockTransitionPending = false
    global.fetch = fetchMock
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ data: { id: 'prop-1', status: 'ACTIVE' }, error: null }),
    })
  })

  it('stays pending after a successful PATCH until the refresh settles, then shows the new action', async () => {
    const initial = renderButton('DRAFT')
    const button = getButton(initial)
    expect(button.props.disabled).toBe(false)
    expect(textOf(button.props.children)).toContain('Dashboard.property.hub.publish')

    button.props.onClick?.()
    await flush()

    expect(mockRefresh).toHaveBeenCalledTimes(1)
    const whileRefreshing = getButton(renderButton('DRAFT'))
    expect(whileRefreshing.props.disabled).toBe(true)
    expect(textOf(whileRefreshing.props.children)).toContain('Dashboard.property.hub.publishing')

    mockTransitionPending = false
    const afterRefresh = getButton(renderButton('ACTIVE'))
    expect(afterRefresh.props.disabled).toBe(false)
    expect(textOf(afterRefresh.props.children)).toContain('Dashboard.property.hub.unpublish')
  })

  it('re-enables with an error when the PATCH fails', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ data: null, error: 'No autorizado' }),
    })

    const initial = renderButton('DRAFT')
    getButton(initial).props.onClick?.()
    await flush()

    const afterFailure = renderButton('DRAFT')
    const button = getButton(afterFailure)
    expect(button.props.disabled).toBe(false)
    expect(textOf(afterFailure.props.children)).toContain('No autorizado')
    expect(mockRefresh).not.toHaveBeenCalled()
  })

  it('is never stuck if the refresh finishes without changing the status prop', async () => {
    getButton(renderButton('DRAFT')).props.onClick?.()
    await flush()
    expect(getButton(renderButton('DRAFT')).props.disabled).toBe(true)

    mockTransitionPending = false
    expect(getButton(renderButton('DRAFT')).props.disabled).toBe(false)
  })
})
