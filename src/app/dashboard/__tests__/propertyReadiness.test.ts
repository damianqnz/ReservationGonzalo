import { buildPropertyReadiness } from '@/domains/property/lib/propertyReadiness'

const READY = {
  title: 'Casa M&O',
  description: 'Casa ampla junto ao mar em Lisboa',
  address: 'Rua Principal 12',
  city: 'Lisboa',
  pricePerNight: 120,
  hasRooms: false,
  roomsCount: 0,
  imagesCount: 3,
  hasAccessDetails: true,
}

describe('property readiness checklist (S5)', () => {
  it('marks a complete single-unit property as ready', () => {
    const result = buildPropertyReadiness(READY)

    expect(result.items.map((item) => item.id)).toEqual([
      'details',
      'location',
      'pricing',
      'photos',
      'access',
    ])
    expect(result.items.every((item) => item.done)).toBe(true)
    expect(result.completed).toBe(result.total)
    expect(result.ready).toBe(true)
  })

  it('requires at least one room when the property is rented by rooms', () => {
    const noRooms = buildPropertyReadiness({ ...READY, hasRooms: true, roomsCount: 0 })
    expect(noRooms.items.find((item) => item.id === 'rooms')?.done).toBe(false)
    expect(noRooms.ready).toBe(false)

    const withRoom = buildPropertyReadiness({ ...READY, hasRooms: true, roomsCount: 2 })
    expect(withRoom.items.find((item) => item.id === 'rooms')?.done).toBe(true)
    expect(withRoom.ready).toBe(true)
  })

  it('flags missing photos, access details, description and pricing', () => {
    const result = buildPropertyReadiness({
      ...READY,
      description: 'curta',
      pricePerNight: 0,
      imagesCount: 0,
      hasAccessDetails: false,
    })

    const done = Object.fromEntries(result.items.map((item) => [item.id, item.done]))
    expect(done.details).toBe(false)
    expect(done.pricing).toBe(false)
    expect(done.photos).toBe(false)
    expect(done.access).toBe(false)
    expect(done.location).toBe(true)
    expect(result.completed).toBe(1)
    expect(result.ready).toBe(false)
  })
})
