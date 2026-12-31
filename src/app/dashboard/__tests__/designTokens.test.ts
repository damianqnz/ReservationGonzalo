import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

const ROOT = join(__dirname, '../../../..')

// Dashboard-only UI. Public components that live in the same folders
// (property page, cards, gallery, landing sections, guest polling) are excluded.
const PUBLIC_COMPONENTS = new Set([
  'PropertyDetailsClient.tsx',
  'PropertyCard.tsx',
  'PropertyMap.tsx',
  'PropertyMapWrapper.tsx',
  'PropertyGallery.tsx',
  'GalleryModal.tsx',
  'GuestReviews.tsx',
  'RoomsSection.tsx',
  'PendingPolling.tsx',
])

const DIRS = [
  'src/app/dashboard',
  'src/domains/analytics/components',
  'src/domains/booking/components',
  'src/domains/calendar/components',
  'src/domains/invoicing/components',
  'src/domains/notification/components',
  'src/domains/pricing/components',
  'src/domains/property/components',
  'src/domains/review/components',
  'src/domains/room/components',
]

const FILES = [
  'src/shared/components/layout/DashboardSidebar.tsx',
  'src/shared/components/layout/DashboardTopbar.tsx',
  'src/app/dashboard/settings/SettingsSaveBar.tsx',
  'src/shared/components/layout/DashboardLayout.tsx',
  'src/shared/components/layout/DashboardMobileDrawer.tsx',
  'src/shared/components/layout/DashboardBottomBar.tsx',
  'src/shared/components/layout/DashboardBrand.tsx',
  'src/shared/components/ui/ToggleSwitch.tsx',
]

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (name === '__tests__') return []
    if (statSync(full).isDirectory()) return walk(full)
    return /\.tsx$/.test(name) && !PUBLIC_COMPONENTS.has(name) ? [full] : []
  })
}

const files = [...DIRS.flatMap((d) => walk(join(ROOT, d))), ...FILES.map((f) => join(ROOT, f))]

// Forbidden utility → what to use instead (AGENTS.md "Design System").
const FORBIDDEN: [RegExp, string][] = [
  [/\b(?:border|divide|ring)-white\/\d+/, 'use border-line / divide-line / ring-line'],
  [/\bbg-white\/\d+/, 'use bg-wash / bg-wash-strong'],
  [/\bbg-white\b|\btext-white\b|\btext-black\b|\btext-gray-|\bborder-gray-|\bbg-gray-/, 'use design tokens'],
  [/\btext-white\/\d+/, 'use text-text-main / text-background'],
  [/\b(?:bg|text|border)-orange-600\b/, 'use bg-primary + text-background'],
]

describe('dashboard UI uses design-system tokens (S34)', () => {
  it('scans a meaningful set of files', () => {
    expect(files.length).toBeGreaterThan(40)
  })

  it.each(FORBIDDEN)('no %s', (pattern, advice) => {
    const offenders = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) => (pattern.test(line) ? [`${relative(ROOT, file)}:${index + 1}`] : [])),
    )
    expect({ advice, offenders }).toEqual({ advice, offenders: [] })
  })

  it('chart colours are CSS variables, not hex literals', () => {
    const hex = /#[0-9a-fA-F]{3,8}\b/
    const offenders = ['src/domains/analytics/components/AnalyticsClient.tsx', 'src/domains/analytics/components/SparklineSection.tsx'].flatMap(
      (file) =>
        readFileSync(join(ROOT, file), 'utf8')
          .split('\n')
          .flatMap((line, index) => (hex.test(line) ? [`${file}:${index + 1}`] : [])),
    )
    expect(offenders).toEqual([])
  })
})
