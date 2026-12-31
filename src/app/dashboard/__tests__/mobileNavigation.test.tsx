import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '../../../../messages/en.json'
import es from '../../../../messages/es.json'
import pt from '../../../../messages/pt.json'

type Messages = typeof en

const mockCatalogs: Record<string, Messages> = { en, es, pt }
let mockLocale = 'en'
let mockPathname = '/dashboard'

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
  usePathname: () => mockPathname,
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))

const mockSignOut = jest.fn()
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null }),
  signOut: (...args: unknown[]) => mockSignOut(...args),
}))

jest.mock('sileo', () => ({
  sileo: { info: jest.fn(), error: jest.fn() },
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

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-image-src={src} data-image-alt={alt} />
  ),
}))

import DashboardLayout from '@/shared/components/layout/DashboardLayout'
import DashboardSidebar from '@/shared/components/layout/DashboardSidebar'
import DashboardTopbar from '@/shared/components/layout/DashboardTopbar'
import DashboardMobileDrawer from '@/shared/components/layout/DashboardMobileDrawer'
import DashboardBottomBar from '@/shared/components/layout/DashboardBottomBar'
import DashboardBrand from '@/shared/components/layout/DashboardBrand'
import NotificationPanel from '@/domains/notification/components/NotificationPanel'
import {
  BOTTOM_BAR_ITEMS,
  NAV_GROUPS,
  SETTINGS_ITEM,
  formatBadgeCount,
  getBadgeCount,
  isNavItemActive,
} from '@/shared/components/layout/dashboardNav'

function renderMarkup(
  node: ReactNode,
  options: { locale?: 'en' | 'es' | 'pt'; pathname?: string } = {},
): string {
  mockLocale = options.locale ?? 'en'
  mockPathname = options.pathname ?? '/dashboard'
  return renderToStaticMarkup(node)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function anchorTag(html: string, href: string): string {
  return new RegExp(`<a\\b[^>]*href="${escapeRegExp(href)}"[^>]*>`).exec(html)?.[0] ?? ''
}

function anchorBlock(html: string, href: string): string {
  return (
    new RegExp(
      `<a\\b[^>]*href="${escapeRegExp(href)}"[^>]*>[\\s\\S]*?<\\/a>`,
    ).exec(html)?.[0] ?? ''
  )
}

function buttonByLabel(html: string, label: string): string {
  return (
    new RegExp(
      `<button\\b[^>]*aria-label="${escapeRegExp(label)}"[^>]*>[\\s\\S]*?<\\/button>`,
    ).exec(html)?.[0] ?? ''
  )
}

const NAV_ROOTS = [
  '/dashboard',
  '/dashboard/reservations',
  '/dashboard/calendar',
  '/dashboard/properties',
  '/dashboard/clients',
  '/dashboard/reviews',
  '/dashboard/coupons',
  '/dashboard/facturacion',
  '/dashboard/analytics',
  '/dashboard/notifications',
]

describe('S6 active destination matching', () => {
  it('matches /dashboard only exactly', () => {
    expect(isNavItemActive('/dashboard', '/dashboard')).toBe(true)
    expect(isNavItemActive('/dashboard/properties', '/dashboard')).toBe(false)
    expect(isNavItemActive('/dashboard/reservations/42', '/dashboard')).toBe(false)
  })

  it('matches nested routes for section destinations without matching sibling paths', () => {
    expect(isNavItemActive('/dashboard/properties/new', '/dashboard/properties')).toBe(true)
    expect(isNavItemActive('/dashboard/properties/p1/rooms', '/dashboard/properties')).toBe(true)
    expect(isNavItemActive('/dashboard/properties-archive', '/dashboard/properties')).toBe(false)
    expect(isNavItemActive('/dashboard/calendar/2026-05', '/dashboard/calendar')).toBe(true)
    expect(isNavItemActive('/dashboard/reservations/123/edit', '/dashboard/reservations')).toBe(true)
  })

  it('marks only the owning section on a nested route with aria-current and an accent indicator', () => {
    const html = renderMarkup(
      <DashboardSidebar collapsed={false} onToggle={() => {}} />,
      { pathname: '/dashboard/properties/new' },
    )
    const properties = anchorBlock(html, '/dashboard/properties')
    expect(anchorTag(html, '/dashboard/properties')).toContain('aria-current="page"')
    expect(properties).toContain('bg-primary')
    expect(anchorTag(html, '/dashboard')).not.toContain('aria-current')
    expect(anchorTag(html, '/dashboard/reservations')).not.toContain('aria-current')
  })

  it('marks Dashboard on the exact /dashboard path', () => {
    const html = renderMarkup(
      <DashboardSidebar collapsed={false} onToggle={() => {}} />,
      { pathname: '/dashboard' },
    )
    expect(anchorTag(html, '/dashboard')).toContain('aria-current="page"')
    expect(anchorTag(html, '/dashboard/properties')).not.toContain('aria-current')
  })
})

describe('S5 one shared grouped navigation config', () => {
  it('groups destinations under operations, management and insights', () => {
    expect(NAV_GROUPS.map((group) => [group.headingKey, group.items.map((item) => item.href)])).toEqual([
      [
        'operations',
        ['/dashboard', '/dashboard/reservations', '/dashboard/calendar'],
      ],
      [
        'management',
        [
        '/dashboard/properties',
        '/dashboard/clients',
        '/dashboard/reviews',
        '/dashboard/coupons',
        '/dashboard/facturacion',
      ],
      ],
      ['insights', ['/dashboard/analytics', '/dashboard/notifications']],
    ])
    expect(SETTINGS_ITEM.href).toBe('/dashboard/settings')
  })

  it('renders every grouped heading and destination in the sidebar', () => {
    const html = renderMarkup(
      <DashboardSidebar collapsed={false} onToggle={() => {}} />,
    )
    for (const heading of ['Operations', 'Management', 'Insights']) {
      expect(html).toContain(heading)
    }
    for (const href of [...NAV_ROOTS, '/dashboard/settings']) {
      expect(anchorTag(html, href)).not.toBe('')
    }
    expect(html).toContain('Sign out')
  })

  it('renders the same destinations, groups, settings and sign out in the drawer', () => {
    const html = renderMarkup(
      <DashboardMobileDrawer open onOpenChange={() => {}} />,
    )
    expect(html).toContain('role="dialog"')
    for (const heading of ['Operations', 'Management', 'Insights']) {
      expect(html).toContain(heading)
    }
    for (const href of [...NAV_ROOTS, '/dashboard/settings']) {
      expect(anchorTag(html, href)).not.toBe('')
    }
    expect(html).toContain('Sign out')
    expect(buttonByLabel(html, 'Close navigation menu')).not.toBe('')
  })

  it('keeps the drawer closed when closed', () => {
    const html = renderMarkup(
      <DashboardMobileDrawer open={false} onOpenChange={() => {}} />,
    )
    expect(html).not.toContain('role="dialog"')
    expect(anchorTag(html, '/dashboard/properties')).toBe('')
  })
})

describe('S3 bottom tab bar', () => {
  it('offers Dashboard, Reservations, Calendar, Properties and More', () => {
    expect(BOTTOM_BAR_ITEMS.map((item) => item.href)).toEqual([
      '/dashboard',
      '/dashboard/reservations',
      '/dashboard/calendar',
      '/dashboard/properties',
    ])
    const html = renderMarkup(
      <DashboardBottomBar
        onOpenMore={() => {}}
        drawerOpen={false}
        unreadCount={3}
        pendingReviewsCount={2}
      />,
      { pathname: '/dashboard/reservations/42' },
    )
    for (const href of BOTTOM_BAR_ITEMS.map((item) => item.href)) {
      expect(anchorTag(html, href)).not.toBe('')
    }
    expect(html).toMatch(/<button\b[^>]*aria-haspopup="dialog"[\s\S]*?>More<\/span>/)
    expect(anchorTag(html, '/dashboard/reservations')).toContain('aria-current="page"')
    expect(anchorTag(html, '/dashboard')).not.toContain('aria-current')
  })

  it('uses 44px targets, hides at lg, reserves safe-area padding and keeps content clear', () => {
    const html = renderMarkup(
      <DashboardBottomBar
        onOpenMore={() => {}}
        drawerOpen={false}
      />,
    )
    expect(html).toContain('lg:hidden')
    expect(html).toContain('pb-[env(safe-area-inset-bottom,0px)]')
    expect(html).toContain('h-16')
    for (const href of BOTTOM_BAR_ITEMS.map((item) => item.href)) {
      expect(anchorTag(html, href)).toContain('min-h-11')
    }
    expect(html).toMatch(/<button\b[^>]*min-h-11/)
  })

  it('marks More as current when the open page lives outside the four destinations', () => {
    const html = renderMarkup(
      <DashboardBottomBar onOpenMore={() => {}} drawerOpen={false} />,
      { pathname: '/dashboard/settings' },
    )
    expect(html).toMatch(/<button\b[^>]*aria-current="page"[^>]*aria-haspopup="dialog"|<button\b[^>]*aria-haspopup="dialog"[^>]*aria-current="page"/)
    for (const href of BOTTOM_BAR_ITEMS.map((item) => item.href)) {
      expect(anchorTag(html, href)).not.toContain('aria-current')
    }
  })

  it('keeps unread notifications and pending reviews discoverable on More', () => {
    expect(getBadgeCount('notifications', 3, 2)).toBe(3)
    expect(getBadgeCount('reviews', 3, 2)).toBe(2)
    expect(formatBadgeCount(12)).toBe('9+')

    const html = renderMarkup(
      <DashboardBottomBar
        onOpenMore={() => {}}
        drawerOpen={false}
        unreadCount={3}
        pendingReviewsCount={2}
      />,
    )
    expect(html).toContain('5')
    expect(html).toContain('5 pending')
    const reviewsOnly = renderMarkup(
      <DashboardBottomBar
        onOpenMore={() => {}}
        drawerOpen={false}
        pendingReviewsCount={2}
      />,
    )
    expect(reviewsOnly).toContain('2 pending')
  })

  it('places the More badge beside the icon instead of over its dots', () => {
    const html = renderMarkup(
      <DashboardBottomBar onOpenMore={() => {}} drawerOpen={false} unreadCount={12} />,
    )
    const badge = /<span aria-hidden="true" class="([^"]*)">9\+<\/span>/.exec(html)?.[1].split(' ') ?? []
    // The icon is 20px wide and its last dot ends before 18px
    expect(badge).toContain('left-[1.125rem]')
    expect(badge.filter((name) => name.startsWith('-right') || name.startsWith('right'))).toEqual([])
  })
})

describe('S4 sidebar collapse and badges', () => {
  it('shows numeric badges when expanded and dots when collapsed', () => {
    const expanded = renderMarkup(
      <DashboardSidebar
        collapsed={false}
        onToggle={() => {}}
        unreadCount={12}
        pendingReviewsCount={2}
      />,
      { pathname: '/dashboard' },
    )
    expect(anchorBlock(expanded, '/dashboard/notifications')).toContain('9+')
    expect(anchorBlock(expanded, '/dashboard/reviews')).toContain('2')

    const collapsed = renderMarkup(
      <DashboardSidebar
        collapsed
        onToggle={() => {}}
        unreadCount={12}
        pendingReviewsCount={2}
      />,
    )
    const notifications = anchorBlock(collapsed, '/dashboard/notifications')
    expect(notifications).toContain('h-2 w-2')
    expect(notifications).toContain('rounded-full bg-primary')
    expect(anchorBlock(collapsed, '/dashboard/reviews')).toContain('h-2 w-2')
  })

  it('keeps the rg-sidebar-collapsed preference and desktop-only sidebar layout', () => {
    const layoutSource = readFileSync(
      join(process.cwd(), 'src/shared/components/layout/DashboardLayout.tsx'),
      'utf8',
    )
    expect(layoutSource).toContain('rg-sidebar-collapsed')

    const html = renderMarkup(
      <DashboardLayout unreadCount={1} pendingReviewsCount={2}>
        <section>page</section>
      </DashboardLayout>,
    )
    const sidebar = /<aside\b[^>]*>/.exec(html)?.[0] ?? ''
    expect(sidebar).toContain('hidden')
    expect(sidebar).toContain('lg:flex')
    expect(html).toContain('lg:pl-64')
    expect(html).not.toMatch(/(^|\s)pl-64(\s|")/)
  })
})

describe('S2 mobile drawer and shell', () => {
  it('opens only from More: the topbar has no menu button and every drawer link closes it', () => {
    const topbar = renderMarkup(<DashboardTopbar unreadCount={2} />)
    expect(topbar).not.toContain('dashboard-mobile-drawer')
    expect(topbar).not.toContain('lucide-menu')
    expect(topbar).not.toContain('aria-haspopup="dialog"')

    const shell = renderMarkup(
      <DashboardLayout>
        <section>page</section>
      </DashboardLayout>,
    )
    const triggers = shell.match(/<button\b[^>]*aria-haspopup="dialog"[^>]*>/g) ?? []
    expect(triggers).toHaveLength(1)

    const drawer = renderMarkup(<DashboardMobileDrawer open onOpenChange={() => {}} />)
    expect(drawer).toContain('role="dialog"')
    expect(drawer).toContain('aria-modal="true"')
  })

  it('uses Radix dialog with overlay, reduced-motion drawer CSS and close control', () => {
    const drawer = renderMarkup(<DashboardMobileDrawer open onOpenChange={() => {}} />)
    expect(drawer).toContain('rg-drawer-overlay')
    expect(drawer).toContain('rg-drawer-panel')
    expect(drawer).toContain('data-state="open"')

    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    expect(css).toContain('.rg-drawer-overlay')
    expect(css).toContain('.rg-drawer-panel')
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
  })

  it('renders below-lg navigation shell without width-taking sidebar and with phone padding', () => {
    const html = renderMarkup(
      <DashboardLayout unreadCount={1} pendingReviewsCount={2}>
        <section>page</section>
      </DashboardLayout>,
    )
    const header = /<header\b[^>]*>/.exec(html)?.[0] ?? ''
    expect(header).toContain('left-0')
    expect(header).toMatch(/\blg:left-64\b/)
    expect(html).not.toMatch(/(^|\s)left-64(\s|")/)
    const main = /<main\b[^>]*>/.exec(html)?.[0] ?? ''
    expect(main).toContain('px-4')
    expect(main).toContain('sm:px-6')
    expect(main).toContain('lg:px-8')
    expect(main).toContain('env(safe-area-inset-bottom')
    expect(html).toContain('dashboard-shell')
  })

  it('adds viewport-fit=cover so bottom safe-area insets resolve', () => {
    const layoutSource = readFileSync(join(process.cwd(), 'src/app/layout.tsx'), 'utf8')
    expect(layoutSource).toContain("viewportFit: 'cover'")
    const shellSources = ['DashboardLayout.tsx', 'DashboardBottomBar.tsx', 'DashboardMobileDrawer.tsx']
      .map((file) =>
        readFileSync(join(process.cwd(), 'src/shared/components/layout', file), 'utf8'),
      )
      .join('\n')
    expect(shellSources).toContain('env(safe-area-inset-bottom')
  })
})

describe('S7 icons, tokens and weights', () => {
  const LAYOUT_FILES = [
    'DashboardLayout.tsx',
    'DashboardSidebar.tsx',
    'DashboardTopbar.tsx',
    'DashboardMobileDrawer.tsx',
    'DashboardBottomBar.tsx',
    'DashboardBrand.tsx',
  ]

  it('uses Lucide icons instead of Material Symbols in the dashboard shell', () => {
    for (const file of LAYOUT_FILES) {
      const source = readFileSync(
        join(process.cwd(), 'src/shared/components/layout', file),
        'utf8',
      )
      expect(source).not.toContain('material-symbols-outlined')
    }
    const html = renderMarkup(
      <DashboardSidebar collapsed={false} onToggle={() => {}} />,
    )
    expect(html).toMatch(/<svg[^>]*class="[^"]*lucide/)
  })

  it('avoids synthetic bold weights and raw hex colours in shell components', () => {
    for (const file of LAYOUT_FILES) {
      const source = readFileSync(
        join(process.cwd(), 'src/shared/components/layout', file),
        'utf8',
      )
      expect(source).not.toMatch(/\bfont-(?:bold|semibold|extrabold|black)\b/)
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })
})

describe('S8 topbar and notification panel fit at 320px', () => {
  it('gives search the free space with a short placeholder and hides secondary chat on phones', () => {
    const html = renderMarkup(
      <DashboardTopbar unreadCount={4} />,
    )
    expect(html).toMatch(/<form\b[^>]*role="search"[^>]*class="[^"]*\bmin-w-0\b/)
    expect(html).toMatch(/<input\b[^>]*type="search"[^>]*placeholder="Search"/)
    expect(html).toContain('aria-label="Search reviews, bookings or properties..."')
    expect(anchorTag(html, '/dashboard/settings')).toBe('')
    expect(buttonByLabel(html, 'Open inbox')).toContain('hidden sm:flex')
    expect(buttonByLabel(html, 'Notifications')).toContain('h-11 w-11')
  })

  it('pins the notification panel inside a narrow viewport and keeps it on screen on desktop', () => {
    const html = renderMarkup(<NotificationPanel onClose={() => {}} />)
    expect(html).toContain('fixed')
    expect(html).toContain('inset-x-3')
    expect(html).toContain('sm:absolute')
    expect(html).toContain('sm:right-0')
    expect(html).toContain('sm:w-96')
    expect(html).toContain('max-w-[calc(100vw-1.5rem)]')
    expect(html).toContain('100dvh')
  })

  it('caps the profile dropdown width so it stays on screen', () => {
    const source = readFileSync(
      join(process.cwd(), 'src/shared/components/layout/DashboardTopbar.tsx'),
      'utf8',
    )
    expect(source).toContain('max-w-[calc(100vw-1.5rem)]')
  })
})

describe('L3 mobile polish', () => {
  it('lets the brand subtitle wrap instead of truncating in sidebar and drawer', () => {
    const brand = renderMarkup(<DashboardBrand subtitle="Portal del Administrador" />)
    const subtitle = /<span[^>]*>Portal del Administrador<\/span>/.exec(brand)?.[0] ?? ''
    expect(subtitle).not.toContain('truncate')
    expect(subtitle).toContain('break-words')

    const drawer = renderMarkup(
      <DashboardMobileDrawer open onOpenChange={() => {}} />,
      { locale: 'es' },
    )
    expect(drawer).toContain('Portal del Administrador')
  })

  it('fits every bottom bar label at 320px in pt, en and es without truncation', () => {
    for (const locale of ['pt', 'en', 'es'] as const) {
      const html = renderMarkup(
        <DashboardBottomBar onOpenMore={() => {}} drawerOpen={false} />,
        { locale },
      )
      expect(html).not.toContain('truncate')
      expect(html).toContain('text-[9px]')
    }
  })

  it('renders group headings with the body font, not the display serif', () => {
    const sidebar = renderMarkup(
      <DashboardSidebar collapsed={false} onToggle={() => {}} />,
    )
    expect(/<h2[^>]*>Operations<\/h2>/.exec(sidebar)?.[0] ?? '').toContain('font-body')

    const drawer = renderMarkup(<DashboardMobileDrawer open onOpenChange={() => {}} />)
    expect(/<h2[^>]*>Operations<\/h2>/.exec(drawer)?.[0] ?? '').toContain('font-body')
  })

  it('keeps the notification panel above the bottom tab bar with its footer visible', () => {
    const html = renderMarkup(<NotificationPanel onClose={() => {}} />)
    expect(html).toContain('max-h-[calc(100dvh-10rem')
    expect(html).toContain('lg:max-h-[calc(100dvh-6rem)]')
    expect(html).not.toContain('max-height:calc(100dvh - 6rem)')
    expect(html).toContain('min-h-0')
    expect(html).toContain('shrink-0')
  })
})

describe('S9 new navigation strings exist in every locale', () => {
  const NEW_STRINGS: [string, string, string, string][] = [
    [
      'Layout.Dashboard.sidebar.groups.operations',
      'Operações',
      'Operations',
      'Operaciones',
    ],
    [
      'Layout.Dashboard.sidebar.groups.management',
      'Gestão',
      'Management',
      'Gestión',
    ],
    [
      'Layout.Dashboard.sidebar.groups.insights',
      'Análises',
      'Insights',
      'Análisis',
    ],
    [
      'Layout.Dashboard.sidebar.navigation',
      'Navegação do painel',
      'Dashboard navigation',
      'Navegación del panel',
    ],
    [
      'Layout.Dashboard.mobile.closeMenu',
      'Fechar menu de navegação',
      'Close navigation menu',
      'Cerrar menú de navegación',
    ],
    [
      'Layout.Dashboard.mobile.menuTitle',
      'Navegação',
      'Navigation',
      'Navegación',
    ],
    [
      'Layout.Dashboard.mobile.menuDescription',
      'Todas as secções do painel e ações da conta',
      'All dashboard sections and account actions',
      'Todas las secciones del panel y acciones de la cuenta',
    ],
    [
      'Layout.Dashboard.mobile.bottomNav',
      'Navegação do painel',
      'Dashboard navigation',
      'Navegación del panel',
    ],
    ['Layout.Dashboard.mobile.more', 'Mais', 'More', 'Más'],
    [
      'Layout.Dashboard.mobile.morePending',
      '{count} pendentes',
      '{count} pending',
      '{count} pendientes',
    ],
  ]

  function flatValue(catalog: Messages, dotPath: string): unknown {
    return dotPath
      .split('.')
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === 'object' && part in node
            ? (node as Record<string, unknown>)[part]
            : undefined,
        catalog,
      )
  }

  it.each(NEW_STRINGS)('%s is present in pt, en and es', (key, ptText, enText, esText) => {
    expect(flatValue(pt, key)).toBe(ptText)
    expect(flatValue(en, key)).toBe(enText)
    expect(flatValue(es, key)).toBe(esText)
  })

  it.each([
    ['en', 'Operations', 'More', 'Search', 'Dashboard navigation'],
    ['es', 'Operaciones', 'Más', 'Buscar', 'Navegación del panel'],
    ['pt', 'Operações', 'Mais', 'Procurar', 'Navegação do painel'],
  ] as const)('renders the new navigation copy in %s', (locale, heading, more, search, bottomNav) => {
    const sidebar = renderMarkup(
      <DashboardSidebar collapsed={false} onToggle={() => {}} />,
      { locale },
    )
    expect(sidebar).toContain(heading)
    expect(sidebar).toContain(bottomNav)

    const bottom = renderMarkup(
      <DashboardBottomBar onOpenMore={() => {}} drawerOpen={false} />,
      { locale },
    )
    expect(bottom).toContain(more)
    expect(bottom).toContain(bottomNav)

    const topbar = renderMarkup(
      <DashboardTopbar unreadCount={0} />,
      { locale },
    )
    expect(topbar).toContain(`placeholder="${search}"`)

    const drawer = renderMarkup(
      <DashboardMobileDrawer open onOpenChange={() => {}} />,
      { locale },
    )
    expect(drawer).toContain(heading)
  })
})
