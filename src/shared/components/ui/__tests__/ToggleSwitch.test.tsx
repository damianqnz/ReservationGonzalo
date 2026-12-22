import { renderToStaticMarkup } from 'react-dom/server'
import ToggleSwitch from '../ToggleSwitch'

const noop = () => undefined

function html(props: Partial<React.ComponentProps<typeof ToggleSwitch>> = {}) {
  return renderToStaticMarkup(<ToggleSwitch checked={false} onChange={noop} label="Email alerts" {...props} />)
}

describe('ToggleSwitch accessibility', () => {
  it('is a switch exposing its state', () => {
    expect(html({ checked: true })).toContain('role="switch"')
    expect(html({ checked: true })).toContain('aria-checked="true"')
    expect(html({ checked: false })).toContain('aria-checked="false"')
  })

  it('names the switch with the label prop and associates the visible label', () => {
    const out = html()
    expect(out).toContain('aria-label="Email alerts"')
    const id = /<button[^>]* id="([^"]+)"/.exec(out)?.[1]
    expect(id).toBeTruthy()
    expect(out).toContain(`<label for="${id}"`)
  })

  it('keeps the accessible name but renders no visible label when hideLabel is set', () => {
    const out = html({ hideLabel: true })
    expect(out).toContain('aria-label="Email alerts"')
    expect(out).not.toContain('<label')
  })

  it('links the helper text with aria-describedby', () => {
    const out = html({ helper: 'Sent to your inbox' })
    const describedBy = /aria-describedby="([^"]+)"/.exec(out)?.[1]
    expect(describedBy).toBeTruthy()
    expect(out).toContain(`id="${describedBy}"`)
    expect(html()).not.toContain('aria-describedby')
  })

  it('is disabled through the native attribute', () => {
    expect(html({ disabled: true })).toMatch(/<button[^>]* disabled=""/)
  })

  it('does not use the removed aria-pressed pattern', () => {
    expect(html()).not.toContain('aria-pressed')
  })
})
