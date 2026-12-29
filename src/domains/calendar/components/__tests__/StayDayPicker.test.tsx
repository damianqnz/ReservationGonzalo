import { renderToStaticMarkup } from 'react-dom/server'
import { enGB } from 'react-day-picker/locale'
import StayDayPicker from '../StayDayPicker'

const html = (to = new Date(2090, 2, 9)) =>
  renderToStaticMarkup(
    <StayDayPicker
      blocked={['2090-03-10']}
      from={new Date(2090, 2, 8)}
      to={to}
      onChange={() => {}}
      locale={enGB}
      unavailableLabel="Blocked"
    />,
  )

const cell = (markup: string, day: string) =>
  new RegExp(`<td[^>]*data-day="${day}"[^>]*>.*?</td>`).exec(markup)![0]

describe('StayDayPicker', () => {
  beforeAll(() => jest.useFakeTimers().setSystemTime(new Date(2090, 2, 1)))
  afterAll(() => jest.useRealTimers())

  it('disables a blocked day, strikes it through and says so to screen readers', () => {
    const blocked = cell(html(), '2090-03-10')
    expect(blocked).toContain('disabled=""')
    expect(blocked).toContain('line-through')
    expect(blocked).toMatch(/aria-label="[^"]*10 March[^"]*, Blocked"/)
  })

  it('does not strike through or call unavailable a chosen check-out on the first blocked night', () => {
    const checkOut = cell(html(new Date(2090, 2, 10)), '2090-03-10')
    expect(checkOut).not.toContain('disabled')
    expect(checkOut).not.toContain('line-through')
    expect(checkOut).not.toContain('Blocked')
  })

  it('takes its colours from the Arko day picker theme, not the library defaults', () => {
    expect(html()).toMatch(/^<div class="rdp-custom rdp-stay">/)
  })

  it('leaves free days alone', () => {
    const free = cell(html(), '2090-03-12')
    expect(free).not.toContain('disabled')
    expect(free).not.toContain('line-through')
    expect(free).not.toContain('Blocked')
  })
})
