import { renderToStaticMarkup } from 'react-dom/server'
import AccessForm from '../AccessForm'

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}(${Object.values(values).join(',')})` : key,
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }) }))
jest.mock('sileo', () => ({ sileo: { promise: jest.fn() } }))

const property = {
  id: 'p1', title: 'Casa', accessCode: '1234' as string | null, wifiName: null, wifiPassword: null,
  floor: null, accessInstructions: null, contactPhone: null, accessAutoSend: true, accessSendHoursBefore: 24,
}
const html = (data: Partial<typeof property> = {}) =>
  renderToStaticMarkup(<AccessForm property={{ ...property, ...data }} />)

describe('AccessForm — sending to the guest', () => {
  it('shows the automatic switch and the hours with their range', () => {
    const out = html({ accessSendHoursBefore: 48 })
    expect(out).toMatch(/role="switch" aria-checked="true"/)
    expect(out).toMatch(/<input[^>]*id="property-access-hours"[^>]*min="1"[^>]*max="168"[^>]*value="48"/)
    expect(out).toContain('hoursHelp(1,168)')
  })

  it('hides the hours when sending is left to the host', () => {
    const out = html({ accessAutoSend: false })
    expect(out).not.toContain('property-access-hours')
    expect(out).toContain('autoOffHelp')
  })

  it('previews what stops the send, and what is left out', () => {
    const missing = html({ accessCode: null })
    expect(missing).toContain('previewMissing')
    expect(missing).toContain('missing.entry')
    const ready = html()
    expect(ready).toContain('previewReady')
    expect(ready).toContain('previewOptional(wifiNameLabel, floorLabel, instructionsLabel, contactLabel)')
  })
})
