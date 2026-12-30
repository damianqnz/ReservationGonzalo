import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '../../../../messages/en.json'
import es from '../../../../messages/es.json'
import pt from '../../../../messages/pt.json'

const mockCatalogs: Record<string, typeof en> = { en, es, pt }
let mockLocale = 'pt'

jest.mock('next-intl', () => ({
  useLocale: () => mockLocale,
  useTranslations: (namespace?: string) => (key: string, vars?: Record<string, unknown>) => {
    const path = namespace ? `${namespace}.${key}` : key
    const value = path.split('.').reduce<unknown>((node, part) => {
      if (node && typeof node === 'object' && part in node) {
        return (node as Record<string, unknown>)[part]
      }
      return undefined
    }, mockCatalogs[mockLocale])

    if (typeof value !== 'string') return path
    return value
      .replace(
        /\{(\w+), plural, =1 \{([^}]*)\} other \{([^}]*)\}/g,
        (_match, name: string, one: string, other: string) => {
          const count = Number(vars?.[name] ?? 0)
          return (count === 1 ? one : other).replace(/#/g, String(count))
        },
      )
      .replace(/\{(\w+)\}/g, (match, name: string) =>
        vars && name in vars ? String(vars[name]) : match,
      )
  },
}))

jest.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))

jest.mock('sileo', () => ({
  sileo: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}))

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string
  children?: ReactNode
}

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: LinkProps) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import NotificationsClient from '@/domains/notification/components/NotificationsClient'
import ReviewsClient from '@/domains/review/components/ReviewsClient'
import SettingsClient from '@/app/dashboard/settings/SettingsClient'
import SettingsSaveBar from '@/app/dashboard/settings/SettingsSaveBar'

function renderMarkup(node: ReactNode): string {
  mockLocale = 'pt'
  return renderToStaticMarkup(node)
}

describe('S10 notifications page fits 320px', () => {
  it('keeps the filter tabs inside a contained scroller and wraps long list text', () => {
    const html = renderMarkup(
      <NotificationsClient
        initialItems={[
          {
            id: 'n1',
            type: 'NEW_BOOKING',
            title: 'Nova reserva para Casa M&O',
            message: 'Um hóspede fez uma reserva com uma mensagem muito longa que precisa de quebrar linha.',
            isRead: false,
            createdAt: new Date('2026-01-02T10:00:00Z').toISOString(),
          },
        ]}
        initialUnread={1}
        initialHasMore={false}
        pageSize={20}
      />,
    )
    expect(html).toContain('min-w-0 max-w-full')
    expect(html).toContain('overflow-x-auto')
    expect(html).toContain('shrink-0 whitespace-nowrap')
    expect(html).toContain('break-words')
  })
})

describe('S10 analytics page fits 320px', () => {
  it('constrains header selectors and section cards to the viewport', () => {
    const source = readFileSync(
      join(process.cwd(), 'src/domains/analytics/components/AnalyticsClient.tsx'),
      'utf8',
    )
    expect(source).toContain('w-full min-w-0 max-w-full sm:w-auto')
    expect(source).toContain('bg-surface rounded-xl border border-line shadow-sm min-w-0')
    expect(source).toContain('overflow-x-auto')
  })
})

describe('S10 settings has no clipped controls on phones', () => {
  it('hides the save bar while nothing changed and wraps account text', () => {
    const html = renderMarkup(
      <SettingsClient
        user={{
          name: 'Gonzalo Rodríguez',
          email: 'gonzalo.rodriguez.con-un-correo-muy-largo@reservationgonzalo.com',
          image: null,
          createdAt: new Date('2026-01-01T00:00:00Z'),
        }}
        initialEmailNotifications
        initialMaintenance={false}
      />,
    )
    expect(html).not.toContain('Guardar Configurações')
    expect(html).not.toContain('Descartar Alterações')
    expect(html).not.toMatch(/class="fixed /)
    expect(html).toContain('break-all')
  })

  it.each([
    ['unsaved changes', true, false],
    ['a save in flight', false, true],
  ])('shows the save bar above the tab bar with %s', (_case, dirty, saving) => {
    const html = renderMarkup(
      <SettingsSaveBar dirty={dirty} saving={saving} onDiscard={() => {}} onSave={() => {}} />,
    )
    const bar = /<div[^>]*class="[^"]*fixed[^"]*"[^>]*>/.exec(html)?.[0] ?? ''
    expect(bar).toContain('left-0')
    expect(bar).toContain('lg:left-64')
    expect(bar).toContain('bottom-[calc(4rem+env(safe-area-inset-bottom,0px))]')
    expect(html).not.toMatch(/(^|\s)left-64(\s|")/)
    expect(html).toContain('Descartar Alterações')
    expect((html.match(/disabled=""/g) ?? []).length).toBe(saving ? 2 : 0)
  })

  it('cancels the parent stack spacing so the save bar stays flush with the tab bar', () => {
    const html = renderMarkup(
      <SettingsSaveBar dirty saving={false} onDiscard={() => {}} onSave={() => {}} />,
    )
    // A space-y parent gives the bar a bottom margin, which lifts a fixed element
    expect(/<div class="([^"]*)"/.exec(html)?.[1].split(' ')).toContain('mb-0')
  })

  it('renders no save bar without changes', () => {
    expect(
      renderMarkup(
        <SettingsSaveBar dirty={false} saving={false} onDiscard={() => {}} onSave={() => {}} />,
      ),
    ).toBe('')
  })
})

describe('S10 reviews stat cards are not clipped on phones', () => {
  it('uses compact stat cards and wraps long property text', () => {
    const html = renderMarkup(
      <ReviewsClient
        initialReviews={[]}
        properties={[]}
        stats={{ total: 0, pending: 0, approved: 0, rejected: 0 }}
        filters={{ status: 'all', propertyId: 'all', source: 'all' }}
      />,
    )
    expect(html).toContain('p-3 sm:p-6')
    expect(html).toContain('min-w-0')
    expect(html).not.toContain('font-black')
  })
})

describe('S11 dashboard summary cards are compact on phones', () => {
  it('uses two stat cards per row and stacks the header action', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
    expect(source).toMatch(/grid-cols-2[^"]*lg:grid-cols-4/)
    expect(source).toMatch(/flex-col[^"]*sm:flex-row/)
    expect(source).toContain('break-words')
  })
})

describe('Tawk chat cannot cover the dashboard bottom bar', () => {
  it('does not inject the widget script on hidden dashboard paths', () => {
    const source = readFileSync(
      join(process.cwd(), 'src/shared/components/ui/TawkChat.tsx'),
      'utf8',
    )
    expect(source).toContain('if (shouldHide(pathname)) return')
  })
})
