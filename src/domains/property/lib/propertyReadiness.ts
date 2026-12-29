export interface PropertyReadinessInput {
  title: string
  description: string
  address: string
  city: string
  pricePerNight: number
  hasRooms: boolean
  roomsCount: number
  imagesCount: number
  hasAccessDetails: boolean
}

export type ReadinessItemId =
  | 'details'
  | 'location'
  | 'pricing'
  | 'photos'
  | 'rooms'
  | 'access'

export interface ReadinessItem {
  id: ReadinessItemId
  done: boolean
}

export interface PropertyReadiness {
  items: ReadinessItem[]
  completed: number
  total: number
  ready: boolean
}

/** Deterministic publish-readiness checklist shared by the hub and the create review step. */
export function buildPropertyReadiness(input: PropertyReadinessInput): PropertyReadiness {
  const items: ReadinessItem[] = [
    {
      id: 'details',
      done: input.title.trim().length >= 3 && input.description.trim().length >= 10,
    },
    {
      id: 'location',
      done: input.address.trim().length >= 5 && input.city.trim().length >= 2,
    },
    {
      id: 'pricing',
      done: Number.isFinite(input.pricePerNight) && input.pricePerNight > 0,
    },
    {
      id: 'photos',
      done: input.imagesCount > 0,
    },
  ]

  if (input.hasRooms) {
    items.push({ id: 'rooms', done: input.roomsCount > 0 })
  }

  items.push({ id: 'access', done: input.hasAccessDetails })

  const completed = items.filter((item) => item.done).length
  return {
    items,
    completed,
    total: items.length,
    ready: completed === items.length,
  }
}
