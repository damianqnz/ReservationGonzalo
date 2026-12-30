import TawkChat from '../TawkChat'

const mockUsePathname = jest.fn<string, []>()
const mockEffects: (() => void)[] = []

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useEffect: (effect: () => void) => {
    mockEffects.push(effect)
  },
}))

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}))

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null }),
}))

type FakeScript = {
  id?: string
  async?: boolean
  src?: string
  charset?: string
  setAttribute: jest.Mock
}

let created: FakeScript[]
let appendChild: jest.Mock

beforeEach(() => {
  mockEffects.length = 0
  process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID = 'prop123'
  process.env.NEXT_PUBLIC_TAWK_WIDGET_ID = 'widget456'

  created = []
  appendChild = jest.fn()
  const fakeWindow: Record<string, unknown> = {}
  const fakeDocument = {
    getElementById: jest.fn(() => null),
    createElement: jest.fn(() => {
      const el: FakeScript = { setAttribute: jest.fn() }
      created.push(el)
      return el
    }),
    head: { appendChild },
  }

  Object.assign(globalThis, { window: fakeWindow, document: fakeDocument })
})

afterEach(() => {
  delete process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID
  delete process.env.NEXT_PUBLIC_TAWK_WIDGET_ID
  Reflect.deleteProperty(globalThis, 'window')
  Reflect.deleteProperty(globalThis, 'document')
})

function renderTawk(pathname: string) {
  mockUsePathname.mockReturnValue(pathname)
  TawkChat()
  for (const effect of mockEffects) effect()
}

describe('TawkChat script injection', () => {
  // Those pages show door and wifi codes: no third-party script there
  it.each(['/portal/RG-ABC123', '/confirmacion'])('never injects the script on %s', (path) => {
    renderTawk(path)
    expect(appendChild).not.toHaveBeenCalled()
  })

  it('never injects the Tawk script on /review or /review/*', () => {
    for (const path of ['/review', '/review/b1']) {
      renderTawk(path)
      expect(appendChild).not.toHaveBeenCalled()
      expect(created).toHaveLength(0)
    }
  })

  it('still injects the Tawk script on /', () => {
    renderTawk('/')
    expect(appendChild).toHaveBeenCalledTimes(1)
    expect(created).toHaveLength(1)
    expect(created[0].id).toBe('tawk-script')
    expect(created[0].src).toBe('https://embed.tawk.to/prop123/widget456')
  })
})
