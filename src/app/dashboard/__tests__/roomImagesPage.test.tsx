import type { AnchorHTMLAttributes, ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const mockAuth = jest.fn()
jest.mock('@/shared/lib/auth', () => ({ auth: () => mockAuth() }))

const mockFindUnique = jest.fn()
jest.mock('@/shared/lib/db', () => ({
  db: { room: { findUnique: (...args: unknown[]) => mockFindUnique(...args) } },
}))

jest.mock('@/shared/lib/cloudinary', () => ({
  resolveImageUrl: (img: { url: string }) => img.url,
}))

jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`)
  },
  notFound: () => {
    throw new Error('notFound')
  },
}))

jest.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => (key: string, vars?: Record<string, unknown>) =>
    namespace ? `${namespace}.${key}${vars ? JSON.stringify(vars) : ''}` : key,
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

jest.mock('@/domains/property/components/ImageUploader', () => ({
  __esModule: true,
  default: ({ initialImages }: { initialImages: unknown }) => (
    <span data-initial-images={JSON.stringify(initialImages)} />
  ),
}))

import RoomImagesPage from '@/app/dashboard/properties/[id]/rooms/[roomId]/images/page'

const room = {
  id: 'room-1',
  name: 'Suite',
  propertyId: 'prop-1',
  images: [
    {
      id: 'img-1',
      publicId: 'public-1',
      url: '/photos/kitchen.webp',
      isCover: true,
      alt: 'Cozinha',
      order: 0,
      category: 'COZINHA',
    },
    {
      id: 'img-2',
      publicId: 'public-2',
      url: '/photos/other.webp',
      isCover: false,
      alt: null,
      order: 1,
      category: null,
    },
  ],
  property: {
    id: 'prop-1',
    title: 'Casa M&O',
    slug: 'casa-mo',
    ownerId: 'owner-1',
  },
}

async function renderRoomImages(): Promise<string> {
  mockAuth.mockResolvedValue({ user: { id: 'owner-1', role: 'OWNER' } })
  mockFindUnique.mockResolvedValue(room)
  const element = (await RoomImagesPage({
    params: Promise.resolve({ id: 'prop-1', roomId: 'room-1' }),
  })) as ReactElement
  return renderToStaticMarkup(element)
}

function initialImages(html: string): Array<Record<string, unknown>> {
  const match = /data-initial-images="([^"]*)"/.exec(html)
  if (!match) throw new Error('ImageUploader was not rendered')
  const decoded = match[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
  return JSON.parse(decoded)
}

describe('room images page (S2/S4)', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('selects the stored photo category and passes it to ImageUploader', async () => {
    const html = await renderRoomImages()

    const select = mockFindUnique.mock.calls[0]?.[0]?.select
    expect(select.images.select.category).toBe(true)
    expect(initialImages(html)[0]).toMatchObject({
      id: 'img-1',
      category: 'COZINHA',
    })
  })

  it('leaves an unset category undefined instead of sending null', async () => {
    const html = await renderRoomImages()

    expect(initialImages(html)[1].category).toBeUndefined()
  })
})
