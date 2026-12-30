/** @jest-environment node */
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PrivacyPage from '../privacy/page'
import TermsPage from '../terms/page'
import CookiesPage from '../cookies/page'

jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async (namespace: string) => (key: string, values?: Record<string, unknown>) =>
    values ? `${namespace}.${key}(${Object.values(values).join(',')})` : `${namespace}.${key}`),
}))
jest.mock('@/shared/components/layout/Navbar', () => () => null)
jest.mock('@/shared/components/layout/Footer', () => () => null)
jest.mock('../cookies/CookiePreferencesReset', () => () => null)

const render = async (Page: () => Promise<ReactElement>) => renderToStaticMarkup(await Page())
const pages = [['privacy', PrivacyPage], ['terms', TermsPage], ['cookies', CookiesPage]] as const

afterEach(() => delete process.env.NEXT_PUBLIC_CONTACT_EMAIL)

describe.each(pages)('%s page contact (S12)', (name, Page) => {
  it('uses the configured address', async () => {
    process.env.NEXT_PUBLIC_CONTACT_EMAIL = 'hola@casa.test'
    const html = await render(Page)
    expect(html).toContain('mailto:hola@casa.test')
    expect(html).not.toContain('NoEmail')
  })

  it('shows no address, and says how to get in touch, without one', async () => {
    const html = await render(Page)
    expect(html).not.toContain('mailto:')
    expect(html).not.toContain('@reservationgonzalo')
    expect(html).toContain('contactNoEmail')
    if (name === 'terms') expect(html).toContain('cancelContactNoEmail')
  })
})
