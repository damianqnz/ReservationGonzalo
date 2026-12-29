import { renderToStaticMarkup } from 'react-dom/server'
import SearchCard, { buildSearchRequestParams } from '../SearchCard'
import pt from '../../../../../messages/pt.json'

const effects: (() => void)[] = []

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useEffect: (effect: () => void) => {
    effects.push(effect)
  },
}))

function lookup(ns: string, key: string, vars?: Record<string, unknown>): unknown {
  const value = `${ns}.${key}`
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' && part in node
          ? (node as Record<string, unknown>)[part]
          : undefined,
      pt,
    )
  if (typeof value !== 'string') return value
  return value.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars && name in vars ? String(vars[name]) : match,
  )
}

jest.mock('next-intl', () => ({
  useLocale: () => 'pt',
  useTranslations: (ns: string) => (key: string, vars?: Record<string, unknown>) => {
    const value = lookup(ns, key, vars)
    return typeof value === 'string' ? value : `${ns}.${key}`
  },
}))
jest.mock('next/dynamic', () => () => () => null)

const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

describe('SearchCard home calendar (T1)', () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    effects.length = 0
    fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { properties: [{ id: 'p1' }] } }),
    })
    Object.assign(globalThis, { fetch: fetchMock })
    Object.assign(globalThis, {
      window: {
        matchMedia: () => ({
          matches: false,
          addEventListener: jest.fn(),
          removeEventListener: jest.fn(),
        }),
        innerWidth: 1024,
        innerHeight: 900,
        scrollY: 0,
        scrollTo: jest.fn(),
      },
      document: {
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      },
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'fetch')
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'document')
  })

  it('does not disable dates from just the first property: mounts without fetching any property calendar', async () => {
    renderToStaticMarkup(<SearchCard />)
    for (const effect of [...effects]) effect()
    await flush()
    await flush()

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('builds the search request with the adults and children breakdown (S5)', () => {
    const params = buildSearchRequestParams(new Date(2030, 2, 10), new Date(2030, 2, 12), 2, 1)

    expect(params.get('adults')).toBe('2')
    expect(params.get('children')).toBe('1')
  })

  // The day picker hands out local midnights; run under Europe/Lisbon, UTC and America/Argentina/Buenos_Aires
  it.each([
    ['summer', new Date(2030, 5, 10), new Date(2030, 5, 12), '2030-06-10', '2030-06-12'],
    ['winter', new Date(2030, 0, 9), new Date(2030, 0, 11), '2030-01-09', '2030-01-11'],
    ['the spring clock change', new Date(2030, 2, 31), new Date(2030, 3, 1), '2030-03-31', '2030-04-01'],
  ])('sends the picked calendar days to the search in %s (S10)', (_, from, to, checkIn, checkOut) => {
    const params = buildSearchRequestParams(from, to, 1, 0)

    expect(params.get('checkIn')).toBe(checkIn)
    expect(params.get('checkOut')).toBe(checkOut)
  })
})
