import en from '../../../../../messages/en.json'
jest.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: (ns: string) => (key: string) => {
    const value = `${ns}.${key}`.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' && part in node ? (node as Record<string, unknown>)[part] : undefined), en)
    return typeof value === 'string' ? value : key
  },
}))
jest.mock('sileo', () => ({ sileo: { success: jest.fn(), error: jest.fn(), info: jest.fn() } }))
const mockHooks = { states: [] as unknown[], refs: [] as unknown[], si: 0, ri: 0 }
jest.mock('react', () => {
  const actual = jest.requireActual('react')
  return {
    ...actual,
    useState: (init: unknown) => {
      const i = mockHooks.si++
      if (!(i in mockHooks.states)) mockHooks.states[i] = typeof init === 'function' ? (init as () => unknown)() : init
      return [mockHooks.states[i], (value: unknown) => {
        mockHooks.states[i] = typeof value === 'function' ? (value as (p: unknown) => unknown)(mockHooks.states[i]) : value
      }]
    },
    useRef: (init: unknown) => {
      const i = mockHooks.ri++
      if (!(i in mockHooks.refs)) mockHooks.refs[i] = { current: init }
      return mockHooks.refs[i]
    },
  }
})

import ImageUploader from '@/domains/property/components/ImageUploader'
import PhotoManager from '@/domains/property/components/photos/PhotoManager'
const sala = { id: 'img-1', publicId: 'pub-1', url: '/sala.webp', isCover: true, alt: 'Living room', order: 0, category: 'SALA' as const }
const photo = (id: string, order: number) => ({ id, publicId: `pub-${id}`, url: `/${id}.jpg`, isCover: false, alt: null, order })
const json = (body: unknown) => ({ ok: true, json: async () => body }) as Response
const reset = () => { mockHooks.states = []; mockHooks.refs = []; mockHooks.si = 0; mockHooks.ri = 0 }
const renderHooks = <T,>(C: (props: never) => T, props: unknown): T => { mockHooks.si = 0; mockHooks.ri = 0; return C(props as never) }
const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' })
const drop = (files: File[] = [file('drop.jpg')]) => ({ preventDefault: jest.fn(), dataTransfer: { files } }) as unknown as React.DragEvent<HTMLDivElement>
const uploaderProps = { folder: 'properties/casa/rooms/r1', initialImages: [sala], maxImages: 10, saveImageUrl: '/api/rooms/r1/images', imageBaseUrl: '/api/rooms/r1/images' }
const managerProps = { images: [sala], emptyHint: 'Empty', uploadingCount: 0, error: null, onDismissError: jest.fn(), onSetCover: jest.fn(), onMoveCategory: jest.fn(), onDelete: jest.fn() }
type Uploader = { props: { onAddFiles: (files: File[], category: 'SALA') => Promise<void>; images: Array<{ id: string; category?: string }>; error: string | null; uploadingCount: number } }
type Manager = { props: { onDrop: (event: React.DragEvent<HTMLDivElement>) => void } }

describe('photo upload guards', () => {
  it('keeps the saved photo, continues the batch and shows an error when category PATCH rejects', async () => {
    reset()
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(json({ data: { publicId: 'pub-3', url: '/p3.jpg' } }))
      .mockResolvedValueOnce(json({ data: photo('img-3', 1) }))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(json({ data: { publicId: 'pub-4', url: '/p4.jpg' } }))
      .mockResolvedValueOnce(json({ data: photo('img-4', 2) }))
      .mockResolvedValueOnce(json({}))
    global.fetch = fetchMock as unknown as typeof fetch
    const first = renderHooks(ImageUploader, uploaderProps) as Uploader
    await first.props.onAddFiles([file('a.jpg'), file('b.jpg')], 'SALA')
    const after = renderHooks(ImageUploader, uploaderProps) as Uploader
    expect(after.props.images.map((image) => image.id)).toEqual(['img-1', 'img-3', 'img-4'])
    expect(after.props.images[1].category).toBeUndefined()
    expect(after.props.images[2].category).toBe('SALA')
    expect(after.props.error).toBe(en.Dashboard.photos.connectionError)
    expect(after.props.uploadingCount).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('ignores drops while busy or at the limit, and runs one overlapping batch at a time', async () => {
    let release!: () => void
    const pending = new Promise<void>((resolve) => { release = resolve })
    const onAddFiles = jest.fn(() => pending)
    const props = { ...managerProps, onAddFiles }
    reset()
    const busy = renderHooks(PhotoManager, { ...props, uploadingCount: 1 }) as Manager
    busy.props.onDrop(drop())
    reset()
    const limited = renderHooks(PhotoManager, { ...props, maxImages: 1 }) as Manager
    limited.props.onDrop(drop())
    expect(onAddFiles).not.toHaveBeenCalled()
    reset()
    const ready = renderHooks(PhotoManager, props) as Manager
    ready.props.onDrop(drop())
    ready.props.onDrop(drop())
    expect(onAddFiles).toHaveBeenCalledTimes(1)
    release()
    await pending
    await Promise.resolve()
    ready.props.onDrop(drop())
    expect(onAddFiles).toHaveBeenCalledTimes(2)
  })

  it('ignores an overlapping ImageUploader batch while one is in flight', async () => {
    reset()
    let release!: (response: Response) => void
    const blocked = new Promise<Response>((resolve) => { release = resolve })
    const fetchMock = jest.fn()
      .mockReturnValueOnce(blocked)
      .mockResolvedValueOnce(json({ data: photo('img-9', 1) }))
      .mockResolvedValueOnce(json({}))
    global.fetch = fetchMock as unknown as typeof fetch
    const batch = (renderHooks(ImageUploader, uploaderProps) as Uploader).props.onAddFiles([file('a.jpg')], 'SALA')
    await (renderHooks(ImageUploader, uploaderProps) as Uploader).props.onAddFiles([file('b.jpg')], 'SALA')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    release(json({ data: { publicId: 'pub-9', url: '/p9.jpg' } }))
    await batch
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})
