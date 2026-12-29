import { db } from '@/shared/lib/db'
import { getActivePropertyWithRoomsBySlug } from '../propertyService'

jest.mock('@/shared/lib/db', () => ({
  db: { property: { findUnique: jest.fn() } },
}))
jest.mock('@/shared/lib/cloudinary-server', () => ({ deleteImage: jest.fn() }))
jest.mock('@/shared/lib/cloudinary', () => ({ getImageUrl: jest.fn() }))
jest.mock('@/domains/booking/services/availabilityService', () => ({ checkAvailability: jest.fn() }))

const findUnique = db.property.findUnique as unknown as jest.Mock

describe('getActivePropertyWithRoomsBySlug', () => {
  beforeEach(() => jest.clearAllMocks())

  it('queries the ACTIVE property by slug with active rooms ordered and pets/amenities included', async () => {
    findUnique.mockResolvedValue({ id: 'p1', city: 'Parede', petsAllowed: false, amenities: [] })

    const result = await getActivePropertyWithRoomsBySlug('casa-mo')

    expect(result).toEqual({ id: 'p1', city: 'Parede', petsAllowed: false, amenities: [] })
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { slug: 'casa-mo', status: 'ACTIVE' },
        select: expect.objectContaining({
          city: true,
          country: true,
          bedrooms: true,
          maxGuests: true,
          petsAllowed: true,
          childrenAllowed: true,
          smokingAllowed: true,
          checkInTime: true,
          checkOutTime: true,
          cancellationPolicy: true,
          services: true,
          houseRules: true,
          airbnbUrl: true,
          bookingUrl: true,
          amenities: { select: { amenity: { select: { name: true } } } },
          rooms: expect.objectContaining({
            where: { status: 'ACTIVE' },
            orderBy: { order: 'asc' },
            select: expect.objectContaining({
              description: true,
              services: true,
              bedsList: true,
            }),
          }),
        }),
      }),
    )
  })

  it('returns null when the property does not exist', async () => {
    findUnique.mockResolvedValue(null)
    expect(await getActivePropertyWithRoomsBySlug('missing')).toBeNull()
  })

  it('returns null (not throws) when the database fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {})
    findUnique.mockRejectedValue(new Error('connection lost'))

    await expect(getActivePropertyWithRoomsBySlug('casa-mo')).resolves.toBeNull()
    error.mockRestore()
  })
})
