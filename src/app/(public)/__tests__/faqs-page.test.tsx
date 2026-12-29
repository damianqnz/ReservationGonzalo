const mockGetTranslations = jest.fn(async () => (key: string) => key)

jest.mock('next-intl/server', () => ({
  getTranslations: () => mockGetTranslations(),
}))

jest.mock('@/shared/components/layout/Navbar', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/layout/Footer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/marketing/HelpFaq', () => ({ __esModule: true, default: () => null }))

const SITE = 'https://site.example.test'
const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL
let FaqsPage: typeof import('../faqs/page').default
let generateMetadata: typeof import('../faqs/page').generateMetadata

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SITE_URL = SITE
  ;({ default: FaqsPage, generateMetadata } = await import('../faqs/page'))
})

afterAll(() => {
  if (originalSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
  else process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl
})

describe('/faqs page', () => {
  it('serves the FAQ page at /faqs', () => {
    expect(FaqsPage()).toBeTruthy()
  })

  it('points canonical and Open Graph metadata at /faqs', async () => {
    const metadata = await generateMetadata()
    expect(metadata.alternates?.canonical).toBe(`${SITE}/faqs`)
    expect(metadata.openGraph?.url).toBe(`${SITE}/faqs`)
  })
})
