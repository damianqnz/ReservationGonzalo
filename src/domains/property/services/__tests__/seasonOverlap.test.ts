import { createPricingEntry, updatePricingEntry } from '../propertyService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    room: { findFirst: jest.fn() },
    seasonalPrice: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}))

type Row = { id: string; propertyId: string; roomId: string | null; name: string; startDate: Date; endDate: Date }

const mockDb = db as unknown as Record<string, Record<string, jest.Mock>> & {
  $transaction: jest.Mock
  $executeRaw: jest.Mock
}
let seasons: Row[]

const day = (d: string) => new Date(d)
const row = (id: string, start: string, end: string, roomId: string | null = null): Row => ({
  id, propertyId: 'mine', roomId, name: id, startDate: day(start), endDate: day(end),
})

beforeEach(() => {
  seasons = [row('summer', '2027-07-01', '2027-07-10'), row('august', '2027-08-01', '2027-08-10')]
  mockDb.property.findUnique.mockResolvedValue({ ownerId: 'me' })
  mockDb.room.findFirst.mockResolvedValue({ id: 'room' })
  mockDb.$transaction.mockImplementation(async (run: (tx: unknown) => unknown) => run(db))
  mockDb.seasonalPrice.findFirst.mockImplementation(async ({ where }: { where: {
    propertyId: string; id?: string | { not: string }; roomId?: string | null
    startDate?: { lte: Date }; endDate?: { gte: Date }
  } }) => seasons.find((s) =>
    s.propertyId === where.propertyId &&
    (where.id === undefined || (typeof where.id === 'string' ? s.id === where.id : s.id !== where.id.not)) &&
    (where.roomId === undefined || s.roomId === where.roomId) &&
    (!where.startDate || s.startDate <= where.startDate.lte) &&
    (!where.endDate || s.endDate >= where.endDate.gte)) ?? null)
  mockDb.seasonalPrice.create.mockReset().mockImplementation(async ({ data }: { data: Row }) => data)
  mockDb.seasonalPrice.update.mockReset().mockImplementation(async ({ data }: { data: Row }) => data)
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

const create = (startDate: string, endDate: string, roomId?: string) =>
  createPricingEntry('mine', { kind: 'seasonal', name: 'New', startDate, endDate, pricePerNight: 1, roomId }, 'me', 'OWNER')

const update = (id: string, data: { startDate?: string; endDate?: string; roomId?: string | null }) =>
  updatePricingEntry(id, { kind: 'seasonal', ...data }, 'mine', 'me', 'OWNER')

const overlap = { data: null, error: 'These dates overlap the season "summer".', status: 409 }

describe('season overlap (S9)', () => {
  it.each([
    ['starting on its last night', '2027-07-10', '2027-07-12'],
    ['ending on its first night', '2027-06-28', '2027-07-01'],
    ['inside it', '2027-07-03', '2027-07-04'],
    ['around it', '2027-06-01', '2027-07-20'],
  ])('rejects a new season %s', async (_name, from, to) => {
    await expect(create(from, to)).resolves.toEqual(overlap)
    expect(mockDb.seasonalPrice.create).not.toHaveBeenCalled()
  })

  it.each([
    ['right after', '2027-07-11', '2027-07-20'],
    ['right before', '2027-06-20', '2027-06-30'],
    ['one night', '2027-07-15', '2027-07-15'],
  ])('saves an adjacent or separate season: %s', async (_name, from, to) => {
    await expect(create(from, to)).resolves.toMatchObject({ error: null })
  })

  it('treats a room and the whole property as different targets', async () => {
    await expect(create('2027-07-01', '2027-07-10', 'room')).resolves.toMatchObject({ error: null })
  })

  it('rejects an end before the start', async () => {
    await expect(create('2027-09-02', '2027-09-01')).resolves.toMatchObject({ status: 400 })
  })

  it('serialises saves per property before checking', async () => {
    await create('2027-09-01', '2027-09-02')
    expect(mockDb.$executeRaw).toHaveBeenCalled()
  })

  it('rejects an edit that moves a season onto another', async () => {
    await expect(update('august', { startDate: '2027-07-05' })).resolves.toEqual(overlap)
    expect(mockDb.seasonalPrice.update).not.toHaveBeenCalled()
  })

  it('lets a season be edited over its own dates', async () => {
    await expect(update('summer', { endDate: '2027-07-12' })).resolves.toMatchObject({ error: null })
  })

  it('rejects an edit whose new end is before the stored start', async () => {
    await expect(update('summer', { endDate: '2027-06-30' })).resolves.toMatchObject({ status: 400 })
  })

  describe('stored seasons that already overlap', () => {
    beforeEach(() => seasons.push(row('legacy', '2027-07-05', '2027-07-15')))

    it.each([
      ['name', { name: 'Renamed' }],
      ['price', { pricePerNight: 9 }],
      ['minimum nights', { minNights: 3 }],
      ['price with the unchanged dates and room resent', {
        pricePerNight: 9, startDate: '2027-07-01', endDate: '2027-07-10', roomId: null,
      }],
    ])('can still change the %s', async (_name, data) => {
      await expect(updatePricingEntry('summer', { kind: 'seasonal', ...data }, 'mine', 'me', 'OWNER'))
        .resolves.toMatchObject({ error: null })
      expect(mockDb.seasonalPrice.update).toHaveBeenCalled()
    })

    it.each([
      ['dates', { endDate: '2027-07-11' }],
      ['room, onto a season of that room', { roomId: 'room' }],
    ])('still rejects a change of %s that overlaps', async (_name, data) => {
      seasons.push(row('roomSeason', '2027-07-02', '2027-07-03', 'room'))
      await expect(update('summer', data)).resolves.toMatchObject({ status: 409 })
      expect(mockDb.seasonalPrice.update).not.toHaveBeenCalled()
    })
  })

  it('still answers 404 for an unknown season', async () => {
    await expect(update('nope', { endDate: '2027-06-30' })).resolves.toEqual({
      data: null, error: 'Pricing entry not found.', status: 404,
    })
  })
})
