import FaqPage from '../faq/page'

const mockPermanentRedirect = jest.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

jest.mock('next/navigation', () => ({
  permanentRedirect: (url: string) => mockPermanentRedirect(url),
}))
jest.mock('next-intl/server', () => ({
  getTranslations: jest.fn(async () => (key: string) => key),
}))
jest.mock('@/shared/components/layout/Navbar', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/layout/Footer', () => ({ __esModule: true, default: () => null }))
jest.mock('@/shared/components/marketing/HelpFaq', () => ({ __esModule: true, default: () => null }))

describe('legacy /faq route', () => {
  it('permanently redirects to /faqs', () => {
    expect(() => FaqPage()).toThrow('NEXT_REDIRECT:/faqs')
    expect(mockPermanentRedirect).toHaveBeenCalledWith('/faqs')
  })
})
