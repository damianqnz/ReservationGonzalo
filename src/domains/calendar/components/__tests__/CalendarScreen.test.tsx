import { renderToStaticMarkup } from 'react-dom/server'
import CalendarClient from '../CalendarClient'
import { hooks, reset, settle, textOf, type Node } from '@/domains/pricing/components/__tests__/hookRenderer'
import type { CalendarBlockedDate, CalendarBooking } from '../../types'

const push = jest.fn()
const refresh = jest.fn()
jest.mock('react', () => {
  const actual = jest.requireActual('react')
  const mocked = () => (globalThis as { interactive?: boolean }).interactive
  return {
    ...actual,
    useState: (v: unknown) => (mocked() ? hooks.useState(v) : actual.useState(v)),
    useRef: (v: unknown) => (mocked() ? hooks.useRef(v) : actual.useRef(v)),
    useEffect: (f: () => undefined, d?: unknown[]) => (mocked() ? hooks.useEffect(f, d) : actual.useEffect(f, d)),
    useTransition: () => (mocked() ? [false, (run: () => void) => run()] : actual.useTransition()),
  }
})
jest.mock('@radix-ui/react-dialog', () => ({
  Root: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? <>{children}</> : null),
  Portal: 'x-portal', Overlay: 'x-overlay', Content: 'x-content', Title: 'x-title', Description: 'x-desc', Close: 'x-close',
}))
jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key} ${Object.values(values).join(' ')}` : key,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh }) }))
jest.mock('sileo', () => ({ sileo: { success: jest.fn(), error: jest.fn() } }))

const booking = (id: string, checkIn: string, checkOut: string, status = 'CONFIRMED'): CalendarBooking => ({
  id, confirmationCode: id.toUpperCase(), guestName: id, guestEmail: `${id}@x.pt`, guestPhone: null, guestCount: 2,
  checkIn, checkOut, nights: 2, totalPrice: 240, status, propertyId: 'p1', propertyTitle: 'Casa', roomId: null, roomName: null,
})
const manual: CalendarBlockedDate = {
  id: 'blk', date: '2027-03-18', reason: 'maintenance', type: 'property', propertyId: 'p1', roomId: null, roomName: null,
}
const props = {
  initialMonth: '2027-03',
  today: '2027-03-10',
  properties: [{ id: 'p1', title: 'Casa', hasRooms: false }],
  rooms: [],
  bookings: [booking('ana', '2027-03-08', '2027-03-10'), booking('bruno', '2027-03-10', '2027-03-12'), booking('carla', '2027-03-09', '2027-03-11', 'CANCELLED')],
  blockedDates: [manual],
  propertyIdFilter: '',
  roomIdFilter: '',
}

const html = (extra: Partial<typeof props> = {}) => renderToStaticMarkup(<CalendarClient {...props} {...extra} />)

describe('calendar screen', () => {
  it('has one month grid, one block action and none of the old views or legend', () => {
    const page = html()
    expect(page.match(/role="grid"/g)).toHaveLength(1)
    expect(page.match(/role="gridcell"/g)).toHaveLength(35)
    expect(page.match(/>blockDates</g)).toHaveLength(1)
    // in the agenda heading, never a floating bar
    expect(page).toMatch(/<section[^>]*id="day-agenda"[^>]*>(?:(?!<ul).)*<h3[^>]*>[^<]*<\/h3><button[^>]*min-h-11[^>]*>.{0,600}?blockDates<\/button>/)
    expect(page).not.toContain('sticky')
    for (const gone of ['viewWeek', 'viewDay', 'legendConfirmed', 'selectionHintBottom', 'blockPeriod', 'blockDay']) {
      expect(page).not.toContain(gone)
    }
  })

  it('offers Today only away from the current month', () => {
    expect(html()).not.toContain('>today<')
    expect(html({ initialMonth: '2027-05' })).toContain('>today<')
  })

  it('keeps one tab stop in the grid and describes each day in words', () => {
    const page = html()
    expect(page.match(/data-day="[^"]+"[^>]*tabindex="0"|tabindex="0"[^>]*data-day/g)).toHaveLength(1)
    expect(page).toMatch(/aria-label="[^"]*March 10[^"]*arrival bruno[^"]*departure ana/)
    expect(page).toMatch(/aria-label="[^"]*March 12[^"]*free/)
    expect(page).toMatch(/aria-label="[^"]*March 18[^"]*blocked/)
  })

  it('shows arrivals and departures of the selected day, cancelled ones tucked away', () => {
    const page = html()
    expect(page).toContain('agenda.arrivals')
    expect(page).toContain('agenda.departures')
    expect(page).toMatch(/<details[^>]*>.*agenda\.cancelled 1.*carla.*<\/details>/)
  })

  it('says a free day is free and when the next guest arrives', () => {
    const page = html({ today: '2027-03-01' })
    expect(page).toContain('agenda.free')
    expect(page).toContain('agenda.nextArrival ana')
  })

  it('announces the selected day in words', () => {
    expect(html()).toMatch(/role="status" class="sr-only">[^<]*March 10[^<]*arrival bruno[^<]*departure ana/)
  })

  it('shows no filter that offers a single choice', () => {
    const room = (id: string) => ({ id, name: id, propertyId: 'p1' })
    const two = [...props.properties, { id: 'p2', title: 'Flat', hasRooms: false }]
    const selects = (extra: object) => [...html(extra).matchAll(/<select[^>]*aria-label="([^"]+)"/g)].map((m) => m[1])
    expect(selects({})).toEqual([])
    expect(selects({ rooms: [room('blue')] })).toEqual([])
    expect(selects({ rooms: [room('blue'), room('green')] })).toEqual(['blockModal.roomLabel'])
    expect(selects({ properties: two })).toEqual(['blockModal.propertyLabel'])
    // a room chosen in the URL can always be cleared
    expect(selects({ rooms: [room('blue')], roomIdFilter: 'blue' })).toEqual(['blockModal.roomLabel'])
  })

  it('still shows the screen and a message without properties', () => {
    expect(html({ properties: [], bookings: [], blockedDates: [] })).toContain('empty')
  })
})

describe('calendar actions', () => {
  const fetchMock = jest.fn()
  beforeEach(() => {
    reset()
    push.mockClear()
    refresh.mockClear()
    fetchMock.mockReset()
    global.fetch = fetchMock
    // browser globals the screen reads after a tap
    Object.assign(globalThis, { document: { querySelector: () => null }, matchMedia: () => ({ matches: false }) })
    ;(globalThis as { interactive?: boolean }).interactive = true
  })
  afterAll(() => { (globalThis as { interactive?: boolean }).interactive = false })

  const view = () => settle(<CalendarClient {...props} /> as Node)
  const button = (tree: Node[], label: string) =>
    tree.find((n) => n.type === 'button' && (textOf(n) === label || n.props['aria-label'] === label))!
  const click = (node: Node) => (node.props.onClick as (e: unknown) => void)({ currentTarget: null })
  const field = (tree: Node[], name: string) => tree.find((n) => n.props.name === name)!
  const change = (node: Node, value: string) => (node.props.onChange as (e: unknown) => void)({ target: { value } })
  const submit = (tree: Node[]) =>
    (tree.find((n) => n.type === 'form')!.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} })
  const day = (tree: Node[], date: string) => tree.find((n) => n.type === 'button' && n.props['data-day'] === date)!

  it('navigates by month keeping the filters', async () => {
    click(button(await view(), 'nextMonth'))
    expect(push).toHaveBeenCalledWith('/dashboard/calendar?month=2027-04', { scroll: false })
  })

  it('starts the block form on the selected day and sends the range', async () => {
    click(day(await view(), '2027-03-22'))
    click(button(await view(), 'blockDates'))
    let tree = await view()
    expect(field(tree, 'start').props.value).toBe('2027-03-22')
    expect(field(tree, 'end').props.value).toBe('2027-03-22')
    change(field(tree, 'end'), '2027-03-24')
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ data: { count: 3 }, error: null }) })
    await submit(await view())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/calendar/block')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      propertyId: 'p1', startDate: '2027-03-22', endDate: '2027-03-24', reason: 'owner_use',
    })
    expect(refresh).toHaveBeenCalled()
    tree = await view()
    expect(tree.find((n) => n.type === 'form')).toBeUndefined()
  })

  it('warns about stays and blocked nights in the range', async () => {
    click(button(await view(), 'blockDates'))
    change(field(await view(), 'end'), '2027-03-20')
    const text = (await view()).filter((n) => n.props.role === 'status').map(textOf)
      .find((s) => s.includes('blockModal.conflictTitle'))!
    expect(text).toContain('bruno')
    expect(text).toContain('blockModal.alreadyBlocked 1')
    expect(text).not.toContain('carla')
  })

  it('refuses a range that ends before it starts', async () => {
    click(button(await view(), 'blockDates'))
    change(field(await view(), 'end'), '2027-03-01')
    await submit(await view())
    expect(fetchMock).not.toHaveBeenCalled()
    expect((await view()).filter((n) => n.props.role === 'alert').map(textOf)).toContain('blockModal.invalidDatesDesc')
  })

  it('keeps the form and shows the server error', async () => {
    click(button(await view(), 'blockDates'))
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ data: null, error: 'Room not found.' }) })
    await submit(await view())
    const tree = await view()
    expect(tree.filter((n) => n.props.role === 'alert').map(textOf)).toContain('Room not found.')
    expect(field(tree, 'start').props.value).toBe('2027-03-10')
    expect(refresh).not.toHaveBeenCalled()
  })

  it('unblocks from the block itself after confirming', async () => {
    click(day(await view(), '2027-03-18'))
    click(button(await view(), 'unlock'))
    fetchMock.mockResolvedValue({ ok: true })
    click(button(await view(), 'unblockModal.unlockButton'))
    await view()
    expect(fetchMock).toHaveBeenCalledWith('/api/calendar/block/blk?type=property', { method: 'DELETE' })
    expect(refresh).toHaveBeenCalled()
  })

  it('opens the reservation details with the total', async () => {
    const tree = await view()
    click(tree.find((n) => n.type === 'button' && n.props['data-booking'] === 'bruno')!)
    const open = (await view()).find((n) => n.type === 'x-content')!
    expect(textOf(open)).toBeDefined()
    expect((await view()).map(textOf).join(' ')).toContain('bruno@x.pt')
    expect((await view()).map(textOf).join(' ')).toContain('€240.00')
  })

  it('changes month with a horizontal swipe and ignores a vertical one', async () => {
    const grid = (await view()).find((n) => n.props.role === 'grid')!
    const swipe = (dx: number, dy: number) => {
      ;(grid.props.onTouchStart as (e: unknown) => void)({ touches: [{ clientX: 200, clientY: 200 }] })
      ;(grid.props.onTouchEnd as (e: unknown) => void)({ changedTouches: [{ clientX: 200 + dx, clientY: 200 + dy }] })
    }
    swipe(20, -200)
    expect(push).not.toHaveBeenCalled()
    swipe(-120, 5)
    expect(push).toHaveBeenCalledWith('/dashboard/calendar?month=2027-04', { scroll: false })
  })

  it('moves the single tab stop with the arrow keys and changes month past its edge', async () => {
    const press = async (key: string) => {
      const grid = (await view()).find((n) => n.props.role === 'grid')!
      ;(grid.props.onKeyDown as (e: unknown) => void)({ key, preventDefault() {} })
    }
    const stops = async () => (await view()).filter((n) => n.props.tabIndex === 0).map((n) => n.props['data-day'])
    await press('ArrowDown')
    expect(await stops()).toEqual(['2027-03-17'])
    await press('PageDown')
    expect(push).toHaveBeenCalledWith('/dashboard/calendar?month=2027-04', { scroll: false })
  })
})

describe('bringing the agenda into view', () => {
  const scrollIntoView = jest.fn()
  let reduced = false
  beforeEach(() => {
    reset()
    push.mockClear()
    scrollIntoView.mockClear()
    reduced = false
    Object.assign(globalThis, {
      interactive: true,
      document: { querySelector: (selector: string) => (selector === '#day-agenda [data-entry]' ? { scrollIntoView } : null) },
      matchMedia: () => ({ matches: reduced }),
    })
  })
  afterAll(() => {
    Object.assign(globalThis, { interactive: false, document: undefined, matchMedia: undefined })
  })

  const view = (extra: Partial<typeof props> = {}) => settle(<CalendarClient {...props} {...extra} /> as Node)
  const tap = (tree: Node[], date: string) =>
    (tree.find((n) => n.props['data-day'] === date)!.props.onClick as () => void)()

  it('scrolls the first entry into view after a tap, also on the day already selected', async () => {
    const tree = await view()
    expect(scrollIntoView).not.toHaveBeenCalled()
    tap(tree, '2027-03-22')
    tap(await view(), '2027-03-22')
    await view()
    expect(scrollIntoView.mock.calls).toEqual([
      [{ block: 'nearest', behavior: 'smooth' }],
      [{ block: 'nearest', behavior: 'smooth' }],
    ])
  })

  it('jumps without animation for reduced motion', async () => {
    reduced = true
    tap(await view(), '2027-03-10')
    await view()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
  })

  it('does not move the page for keyboard arrows', async () => {
    const grid = (await view()).find((n) => n.props.role === 'grid')!
    ;(grid.props.onKeyDown as (e: unknown) => void)({ key: 'PageDown', preventDefault() {} })
    await view({ initialMonth: '2027-04' })
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('waits for the month of a tapped neighbouring day to arrive', async () => {
    tap(await view(), '2027-04-02')
    await view()
    expect(push).toHaveBeenCalledWith('/dashboard/calendar?month=2027-04', { scroll: false })
    expect(scrollIntoView).not.toHaveBeenCalled()
    await view({ initialMonth: '2027-04' })
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })
})
