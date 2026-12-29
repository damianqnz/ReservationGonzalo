import type { ReactNode } from 'react'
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
    return value.replace(/\{(\w+)\}/g, (match, name: string) =>
      vars && name in vars ? String(vars[name]) : match,
    )
  },
}))

jest.mock('next/navigation', () => ({
  usePathname: () => '/dashboard/coupons',
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn() }),
}))

jest.mock('sileo', () => ({
  sileo: { success: jest.fn(), error: jest.fn(), info: jest.fn(), promise: jest.fn() },
}))

import CouponsClient from '@/domains/pricing/components/CouponsClient'

function renderMarkup(node: ReactNode): string {
  mockLocale = 'pt'
  return renderToStaticMarkup(node)
}

const SAMPLE_COUPON = {
  id: 'c1',
  code: 'VERAO25',
  type: 'PERCENTAGE' as const,
  discountValue: 25,
  description: 'Desconto de verão para estadias longas em família',
  maxUses: 50,
  minNights: 3,
  minOrderAmount: null,
  expiresAt: new Date('2027-01-15T00:00:00Z').toISOString(),
  isActive: true,
  currentUses: 4,
  createdAt: new Date('2026-01-01T00:00:00Z').toISOString(),
  totalDiscount: 340.5,
}

const STATS = { total: 3, active: 2, totalDiscount: 1240.5 }

describe('S1 dashboard overview stat cards drop the change labels', () => {
  it('does not render the removed change labels on /dashboard', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
    expect(source).not.toMatch(/totalBookingsChange|checkInsArrived|noCheckIns|occupancyMonth/)
  })

  it('keeps the compact summary grid and wrapping', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/dashboard/page.tsx'), 'utf8')
    expect(source).toMatch(/grid-cols-2[^"]*lg:grid-cols-4/)
    expect(source).toContain('break-words')
  })

  it.each([
    'Dashboard.home.totalBookingsChange',
    'Dashboard.home.checkInsArrived',
    'Dashboard.home.noCheckIns',
    'Dashboard.home.occupancyMonth',
  ])('removes the now-unused %s message key from every catalog', (key) => {
    for (const catalog of [en, es, pt]) {
      const value = key
        .split('.')
        .reduce<unknown>((node, part) => {
          if (node && typeof node === 'object' && part in node) {
            return (node as Record<string, unknown>)[part]
          }
          return undefined
        }, catalog)
      expect(value).toBeUndefined()
    }
  })
})

describe('S2 coupons view fits phones and desktop', () => {
  const source = readFileSync(
    join(process.cwd(), 'src/domains/pricing/components/CouponsClient.tsx'),
    'utf8',
  )

  it('is not a panel nested inside the page and never needs sideways scroll', () => {
    expect(source).not.toContain('min-h-screen bg-wash p-8')
    expect(source).not.toContain('overflow-x-auto')
    const pageSource = readFileSync(
      join(process.cwd(), 'src/app/dashboard/coupons/page.tsx'),
      'utf8',
    )
    expect(pageSource).not.toContain('px-8')
  })

  it('stacks the header on phones so the create button is not crushed', () => {
    const html = renderMarkup(
      <CouponsClient initialCoupons={[SAMPLE_COUPON]} stats={STATS} />,
    )
    expect(html).toMatch(
      /class="[^"]*flex-col[^"]*sm:flex-row[^"]*sm:items-end[^"]*sm:justify-between[^"]*"/,
    )
    expect(html).toMatch(/class="[^"]*w-full[^"]*sm:w-auto[^"]*"/)
  })

  it('renders compact stats', () => {
    const html = renderMarkup(
      <CouponsClient initialCoupons={[SAMPLE_COUPON]} stats={STATS} />,
    )
    expect(html).toContain('grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4')
    expect(html).toContain('p-3 sm:p-4')
    expect(html).toContain('col-span-2 sm:col-span-1')
  })

  it('renders a helpful empty state with its own create action', () => {
    const html = renderMarkup(<CouponsClient initialCoupons={[]} stats={STATS} />)
    expect(html).toContain('Ainda não existem cupões')
    expect(html).toContain('Clique em &quot;Criar cupão&quot; para começar')
    // Header create button plus the empty-state call to action
    expect(html.match(/<button/g)?.length).toBe(2)
  })

  it('renders coupons as wrapping cards instead of a sideways-scrolling table', () => {
    const html = renderMarkup(
      <CouponsClient initialCoupons={[SAMPLE_COUPON]} stats={STATS} />,
    )
    expect(html).not.toContain('<table')
    expect(html).toContain('VERAO25')
    expect(html).toContain('Percentagem')
    expect(html).toContain('25%')
    expect(html).toContain('4')
    expect(html).toContain('50')
    expect(html).toContain('break-all')
    expect(html).toContain('break-words')
    expect(html).toContain('aria-label="Eliminar cupão"')
    expect(html).toContain('role="switch"')
  })

  it('opens the create form above the bottom tab bar and keeps actions visible', () => {
    expect(source).toContain('pb-[calc(4rem+env(safe-area-inset-bottom,0px)+0.75rem)]')
    expect(source).toContain('max-h-[calc(100dvh-6rem-env(safe-area-inset-bottom,0px))]')
    expect(source).toContain('role="dialog"')
    expect(source).toContain('aria-modal="true"')
    expect(source).toContain('overflow-y-auto')
    expect(source).toContain('grid-cols-1 gap-3 sm:grid-cols-2')
  })
})
