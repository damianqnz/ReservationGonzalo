/** @jest-environment node */
import { renderToStaticMarkup } from 'react-dom/server'
import LoginScreen from '../LoginScreen'

let query = ''
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
  useSearchParams: () => new URLSearchParams(query),
}))
jest.mock('next-auth/react', () => ({ signIn: jest.fn() }))
jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const render = (value: string) => {
  query = value
  return renderToStaticMarkup(<LoginScreen />)
}

describe('booking lookup after a link that did not work', () => {
  it('shows one neutral notice on the email and code form', () => {
    const html = render('tab=guest&link=invalid')
    expect(html).toContain('linkInvalid')
    expect(html).toContain('id="confirmation-code"')
  })

  it.each(['tab=guest', 'tab=guest&link=other', ''])('shows no notice for "%s"', (value) => {
    expect(render(value)).not.toContain('linkInvalid')
  })
})
