import { resolveImageUrl } from '../cloudinary'

beforeAll(() => {
  process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'demo'
})

describe('resolveImageUrl (S7)', () => {
  it('serves a local url as-is even when the publicId looks like a Cloudinary path', () => {
    expect(
      resolveImageUrl(
        { url: '/world/stop-1-sala.webp', publicId: 'casa-mo/stop-1-sala.webp' },
        { width: 800 },
      ),
    ).toBe('/world/stop-1-sala.webp')
  })

  it('still builds the Cloudinary URL for an uploaded image', () => {
    expect(
      resolveImageUrl(
        { url: 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/p/a', publicId: 'p/a' },
        { width: 800 },
      ),
    ).toBe('https://res.cloudinary.com/demo/image/upload/w_800,f_auto,q_auto/p/a')
  })

  it('still uses the stored url for seed images without a slash publicId', () => {
    expect(resolveImageUrl({ url: 'https://images.example/a', publicId: 'room1_cover' })).toBe(
      'https://images.example/a',
    )
  })
})
