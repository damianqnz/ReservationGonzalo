import { searchProperties } from '../propertyService'
import { quoteStay, SeasonMinNightsError } from '@/domains/pricing/services/pricingService'
import { resetTables } from '@/shared/lib/__tests__/helpers/fakeDb'

jest.mock('@/shared/lib/db', () => jest.requireActual('@/shared/lib/__tests__/helpers/fakeDb'))
jest.mock('@/shared/lib/cloudinary-server', () => ({ deleteImage: jest.fn() }))
jest.mock('@/shared/lib/cloudinary', () => ({ getImageUrl: jest.fn() }))
jest.mock('@/domains/pricing/services/pricingService', () => ({
  ...jest.requireActual('@/domains/pricing/services/pricingService'),
  quoteStay: jest.fn(),
}))

const mockQuote = quoteStay as jest.Mock
const checkIn = new Date('2027-03-01')
const checkOut = new Date('2027-03-03')

beforeEach(() => {
  mockQuote.mockReset()
  resetTables({
    property: [{
      id: 'p1', status: 'ACTIVE', hasRooms: true, maxGuests: 4, minNights: 1, maxNights: 30,
      pricePerNight: 100, cleaningFee: 10, images: [], amenities: [], reviews: [],
    }],
    room: ['r1', 'r2'].map((id, i) => ({
      id, propertyId: 'p1', name: id, type: 'DOUBLE', status: 'ACTIVE', maxGuests: 2, pricePerNight: 50 + i * 10,
    })),
  })
})

const search = async () => (await searchProperties({ checkIn, checkOut })).data?.properties[0]

it('shows the cheapest real quote, not the cheapest base price (S10)', async () => {
  mockQuote.mockImplementation(async (_p: string, roomId: string) =>
    roomId === 'r1' ? { pricePerNight: 90, total: 340 } : { pricePerNight: 62.5, total: 285 })
  await expect(search()).resolves.toMatchObject({ pricePerNight: 62.5, totalPrice: 285, minNights: null })
})

it('reports the season minimum when no unit can be quoted (S9)', async () => {
  mockQuote.mockRejectedValue(new SeasonMinNightsError(4))
  await expect(search()).resolves.toMatchObject({ pricePerNight: 50, totalPrice: null, minNights: 4 })
})

it('keeps the base price and no total without dates', async () => {
  const result = await searchProperties({})
  expect(result.data?.properties[0]).toMatchObject({ pricePerNight: 50, totalPrice: null, minNights: null })
  expect(mockQuote).not.toHaveBeenCalled()
})
