import { renderToStaticMarkup } from 'react-dom/server'
import Footer from '../Footer'
import Navbar from '../Navbar'
import HelpFaq from '@/shared/components/marketing/HelpFaq'
import en from '../../../../../messages/en.json'
import pt from '../../../../../messages/pt.json'
import es from '../../../../../messages/es.json'

type Messages = typeof en

const mockCatalogs: Record<string, Messages> = { pt, en, es }
let mockLocale = 'en'

jest.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: (namespace?: string) => (key: string) => {
    const path = namespace ? `${namespace}.${key}` : key
    const value = path.split('.').reduce<unknown>((node, part) => {
      if (node && typeof node === 'object' && part in node) {
        return (node as Record<string, unknown>)[part]
      }
      return undefined
    }, mockCatalogs[mockLocale])
    return typeof value === 'string' ? value : path
  },
}))

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null }),
  signOut: jest.fn(),
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
  usePathname: () => '/faqs',
}))

function render(node: React.ReactNode, locale: string) {
  mockLocale = locale
  return renderToStaticMarkup(node)
}

const HARDCODED_WHITE = /\b(?:bg|text|border|ring|divide)-white(?:-|\/|\b)/

describe('Footer', () => {
  it.each([
    ['pt', pt, 'Desenvolvido por'],
    ['en', en, 'Developed by'],
    ['es', es, 'Desarrollado por'],
  ])('credits damianbuild.pages.dev in %s with a new-tab external link', (locale, _messages, label) => {
    const html = render(<Footer />, locale)
    const link = /<a[^>]*href="https:\/\/damianbuild\.pages\.dev"[^>]*>/.exec(html)?.[0] ?? ''
    expect(link).toContain('target="_blank"')
    expect(link).toMatch(/rel="noopener noreferrer"|rel="noreferrer noopener"/)
    expect(html).toContain(label)
    expect(html).toContain('damianbuild.pages.dev')
  })

  it('points the FAQ link to /faqs and uses project tokens', () => {
    const html = render(<Footer />, 'en')
    expect(html).toContain('href="/faqs"')
    expect(html).not.toMatch(HARDCODED_WHITE)
  })
})

describe('Navbar', () => {
  it('points FAQ navigation at /faqs', () => {
    const html = render(<Navbar />, 'en')
    expect(html).not.toContain('href="/faq"')
    expect(html).toContain('href="/faqs"')
  })

  it('renders a dark mobile overlay and visible hamburger lines with project tokens', () => {
    const html = render(<Navbar />, 'en')
    expect(html).not.toContain('bg-foreground/85')
    expect(html).toContain('bg-background/85')
    expect(html).not.toMatch(HARDCODED_WHITE)

    const overlay = /<div[^>]*id="menu"[^>]*>/.exec(html)?.[0] ?? ''
    expect(overlay).toContain('bg-background/85')

    const toggle = /<button[^>]*aria-controls="menu"[^>]*>[\s\S]*?<\/button>/.exec(html)?.[0] ?? ''
    expect(toggle).toContain('bg-text-main')
    expect(toggle).not.toContain('bg-surface')
  })
})

describe('HelpFaq', () => {
  it('uses defined project tokens instead of secondary/cream/hardcoded whites', () => {
    const html = render(<HelpFaq />, 'en')
    expect(html).not.toContain('text-secondary')
    expect(html).not.toContain('--color-cream')
    expect(html).toContain('--color-background')
    expect(html).not.toMatch(HARDCODED_WHITE)
  })
})
