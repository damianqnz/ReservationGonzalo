import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

jest.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), back: jest.fn() }),
}))

jest.mock('sileo', () => ({
  sileo: {
    success: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
    promise: jest.fn((promise: Promise<unknown>) => promise.finally(() => undefined)),
  },
}))

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import BedPicker from '@/domains/room/components/BedPicker'
import DeleteRoomModal from '@/domains/room/components/DeleteRoomModal'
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

function render(node: ReactNode): string {
  return renderToStaticMarkup(node).replaceAll('&amp;', '&').replaceAll('&gt;', '>')
}

describe('S3 residual room components fit 320-430px', () => {
  it('BedPicker stacks its add row and lets the select shrink', () => {
    const html = render(<BedPicker value={['Duplo Deluxe']} onChange={jest.fn()} />)

    expect(html).toContain('flex flex-col gap-2 sm:flex-row')
    expect(html).toContain('min-h-11 w-full min-w-0 max-w-full flex-1')
    expect(html).toContain('flex-1')
    expect(html).toContain('min-w-0 break-words')
    expect(html).toContain('shrink-0')
  })

  it('DeleteRoomModal keeps header, warning and footer inside the viewport', () => {
    const html = render(
      <DeleteRoomModal
        room={{ id: 'room-1', name: room.name }}
        isOpen
        onClose={jest.fn()}
        onDeleted={jest.fn()}
      />,
    )

    expect(html).toContain('max-h-[90dvh] w-full max-w-[420px] overflow-y-auto')
    expect(html).toContain('px-4 py-4 sm:px-6')
    expect(html).toContain('flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-4 sm:px-6')
    expect(html).toContain('break-words')
    expect(html).toContain('min-w-0')
  })

  it('RoomEditForm uses padded cards, shrinkable grids and a wrapping footer', () => {
    const html = render(<RoomEditForm propertyId="prop-1" room={room} />)

    expect(html).toContain('space-y-6 min-w-0')
    expect(html).toContain('p-4 sm:p-6')
    expect(html).toContain('grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0')
    expect(html).toContain('min-h-11 w-full min-w-0 max-w-full')
    expect(html).toContain('flex flex-wrap gap-3 pb-8')
    expect(html).toContain('[&_select]:min-w-0')
    expect(html).toContain('break-words')
  })
})
