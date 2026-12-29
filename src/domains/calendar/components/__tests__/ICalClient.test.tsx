import type { ReactElement, ReactNode } from 'react'
import ICalClient from '../ICalClient'
import en from '../../../../../messages/en.json'
import es from '../../../../../messages/es.json'
import pt from '../../../../../messages/pt.json'

const CATALOGS = { en, es, pt } as const
let locale: keyof typeof CATALOGS = 'en'
let state: unknown[] = []
let slot = 0

jest.mock('react', () => ({
  ...jest.requireActual('react'),
  useState: (initial: unknown) => {
    const i = slot++
    if (!(i in state)) state[i] = initial
    return [state[i], (next: unknown) => (state[i] = next)]
  },
  useRef: () => ({ current: null }),
}))
jest.mock('next-intl', () => ({
  useLocale: () => locale,
  useTranslations: (ns: string) => (key: string) =>
    `${ns}.${key}`
      .split('.')
      .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], CATALOGS[locale]) ?? key,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn() }) }))
jest.mock('sileo', () => ({ sileo: { error: jest.fn() } }))

type Element = ReactElement<{ children?: ReactNode; onSubmit?: (e: unknown) => Promise<void> }>

function elements(node: ReactNode): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!node || typeof node !== 'object' || !('props' in node)) return []
  const element = node as Element
  return [element, ...elements(element.props.children)]
}

function render() {
  slot = 0
  return elements(
    ICalClient({
      propertyId: 'p1', propertyTitle: 'Casa', hasRooms: false, rooms: [], syncs: [],
      exportUrlProperty: 'https://example.com/a.ics', exportUrlsRooms: [],
    }),
  )
}

/** Submits the import form against a stubbed response and returns the message shown under it. */
async function importWith(status: number, body: unknown) {
  state = []
  global.fetch = jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body })
  await render().find((e) => e.type === 'form')!.props.onSubmit!({ preventDefault: () => {} })
  return render().find((e) => e.type === 'p' && (e.props as { className?: string }).className === 'text-sm text-red-400')
    ?.props.children
}

describe.each([
  ['en', 'Some events could not be read. The rest were imported. Dates will not be freed automatically while that event stays in the calendar; you can unblock them by hand.'],
  ['es', 'No se pudieron leer algunos eventos. El resto se importó. Las fechas no se liberarán automáticamente mientras ese evento siga en el calendario; puedes desbloquearlas a mano.'],
  ['pt', 'Não foi possível ler alguns eventos. Os restantes foram importados. As datas não serão libertadas automaticamente enquanto esse evento continuar no calendário; pode desbloqueá-las manualmente.'],
] as const)('ICalClient messages in %s', (loc, partial) => {
  beforeEach(() => {
    locale = loc
  })

  it('translates the partial-import warning', async () => {
    expect(await importWith(201, { data: { warning: '2 event(s) unreadable' }, error: null })).toBe(partial)
  })

  it('translates the same-name conflict', async () => {
    const message = CATALOGS[loc].Dashboard.calendar.ical as Record<string, string>
    expect(message.duplicateName).toBeTruthy()
    expect(await importWith(409, { data: null, error: 'A calendar with this name…' })).toBe(message.duplicateName)
  })

  it('still shows other server errors as sent', async () => {
    expect(await importWith(502, { data: null, error: 'Feed answered 500.' })).toBe('Feed answered 500.')
  })
})
