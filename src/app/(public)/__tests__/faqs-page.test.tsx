import { generateMetadata, default as FaqsPage } from '../faqs/page'

const mockGetTranslations = jest.fn(async () => (key: string) => key)

jest.mock('next-intl/server', () => ({
  getTranslations: () => mockGetTranslations(),
}))

jest.mock('@/shared/components/layout/Navbar', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/layout/Footer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/marketing/HelpFaq', () => ({ __esModule: true, default: () => null }))

describe('/faqs page', () => {
  it('serves the FAQ page at /faqs', () => {
    expect(FaqsPage()).toBeTruthy()
  })

  it('points canonical and Open Graph metadata at /faqs', async () => {
    const metadata = await generateMetadata()
    expect(metadata.alternates?.canonical).toBe('https://reservationgonzalo.pt/faqs')
    expect(metadata.openGraph?.url).toBe('https://reservationgonzalo.pt/faqs')
  })
})
