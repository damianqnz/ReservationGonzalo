import { db } from '@/shared/lib/db'
import { updateProperty } from '../propertyService'

jest.mock('@/shared/lib/db', () => ({
  db: { property: { findUnique: jest.fn(), update: jest.fn() } },
}))
jest.mock('@/shared/lib/cloudinary-server', () => ({ deleteImage: jest.fn() }))

const findUnique = db.property.findUnique as unknown as jest.Mock
const update = db.property.update as unknown as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  findUnique.mockResolvedValue({ ownerId: 'o1', minNights: 3, maxNights: 10 })
  update.mockResolvedValue({ id: 'p1' })
})

describe('updateProperty stay limits (S3)', () => {
  it.each([{ minNights: 11 }, { maxNights: 2 }])(
    'rejects a partial update %j that contradicts the stored value, writing nothing',
    async (data) => {
      await expect(updateProperty('p1', data, 'o1', 'OWNER')).resolves.toEqual({
        data: null,
        error: 'Minimum nights cannot exceed maximum nights.',
        status: 400,
      })
      expect(update).not.toHaveBeenCalled()
    },
  )

  it.each([{ minNights: 10 }, { maxNights: 3 }, { minNights: 20, maxNights: 30 }, { title: 'New' }])(
    'saves %j',
    async (data) => {
      await expect(updateProperty('p1', data, 'o1', 'OWNER')).resolves.toMatchObject({ error: null })
      expect(update).toHaveBeenCalledWith(expect.objectContaining({ data }))
    },
  )
})
