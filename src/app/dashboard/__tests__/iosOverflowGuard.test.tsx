import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { readFileSync } from 'fs'
import { join } from 'path'
import { renderToStaticMarkup } from 'react-dom/server'

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
  usePathname: () => '/dashboard',
}))

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null }),
  signOut: jest.fn(),
}))

jest.mock('sileo', () => ({
  sileo: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    promise: jest.fn((promise: Promise<unknown>) => promise.finally(() => undefined)),
  },
}))

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    <span data-image-src={src} data-image-alt={alt} />
  ),
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import DashboardTopbar from '@/shared/components/layout/DashboardTopbar'
import RoomEditForm from '@/domains/room/components/RoomEditForm'

const room = {
  id: 'room-1',
  name: 'Quarto com um nome muito comprido para testar 320px',
  description: null,
  type: 'DOUBLE',
  status: 'ACTIVE',
  maxGuests: 2,
  bedrooms: 1,
  bathrooms: 1,
  bathroomType: 'private',
  beds: 1,
  bedsList: null,
  services: null,
  pricePerNight: 90,
  order: 0,
}

function source(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), 'utf8')
}

describe('S5 iOS horizontal pan guard on the dashboard shell', () => {
  it('clips horizontal overflow and disables horizontal overscroll without creating a scroll container', () => {
    const css = source('src/app/globals.css')
    const shell = /\.dashboard-shell\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''

    expect(shell).toContain('overflow-x: clip;')
    expect(shell).toContain('overscroll-behavior-x: none;')
    expect(shell).not.toContain('overflow-x: hidden')
    expect(shell).not.toMatch(/overflow-y\s*:/)
    expect(source('src/shared/components/layout/DashboardLayout.tsx')).toContain('dashboard-shell')
  })

  it('keeps the topbar translucent but readable, with a solid surface fallback on iOS', () => {
    const html = renderToStaticMarkup(
      <DashboardTopbar unreadCount={0} onOpenMenu={() => {}} drawerOpen={false} />,
    )
    const header = /<header\b[^>]*>/.exec(html)?.[0] ?? ''

    expect(header).not.toContain('bg-surface/80')
    expect(header).toContain('bg-surface/95')
    expect(header).toContain('backdrop-blur-md')
    expect(header).toContain('dashboard-topbar')

    const css = source('src/app/globals.css')
    const supportsIndex = css.indexOf('@supports (-webkit-touch-callout: none)')
    expect(supportsIndex).toBeGreaterThan(-1)
    const iosBlock = css.slice(supportsIndex, supportsIndex + 300)
    expect(iosBlock).toContain('.dashboard-topbar')
    expect(iosBlock).toMatch(/background-color:\s*var\(--color-surface\)/)
  })
})

describe('S5 room form headings contain long unbroken text', () => {
  it('wraps the section title in a shrinkable, breaking span', () => {
    const html = renderToStaticMarkup(
      <RoomEditForm propertyId="prop-1" room={room} />,
    ).replaceAll('&amp;', '&')

    const headings = [...html.matchAll(/<h3\b[^>]*>[\s\S]*?<\/h3>/g)].map((match) => match[0])
    expect(headings.length).toBeGreaterThan(0)
    for (const heading of headings) {
      expect(heading).toMatch(/<h3[^>]*class="[^"]*\bmin-w-0\b/)
      expect(heading).toMatch(/<span[^>]*class="[^"]*\bmin-w-0\b[^"]*\bbreak-words\b/)
    }
  })
})
