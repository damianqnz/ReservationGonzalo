import { createPricingEntry, updatePricingEntry, deletePricingEntry } from '../propertyService'
import { db } from '@/shared/lib/db'

jest.mock('@/shared/lib/db', () => ({
  db: {
    property: { findUnique: jest.fn() },
    room: { findFirst: jest.fn() },
    seasonalPrice: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
    pricingRule: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
  },
}))

type Row = Record<string, unknown>
type Where = Record<string, unknown>

const mockDb = db as unknown as Record<string, Record<string, jest.Mock>>
let seasons: Row[]
let rules: Row[]

const matches = (row: Row, where: Where) => Object.entries(where).every(([k, v]) => row[k] === v)
const notFound = () => Object.assign(new Error('not found'), { code: 'P2025' })
const SEASON_FIELDS = ['id', 'propertyId', 'roomId', 'name', 'startDate', 'endDate', 'pricePerNight', 'minNights']

function table(rows: () => Row[], model: string, fields: string[]) {
  mockDb[model].update.mockImplementation(async ({ where, data }: { where: Where; data: Row }) => {
    const unknown = Object.keys(data).find((k) => !fields.includes(k))
    if (unknown) throw new Error(`Unknown argument \`${unknown}\``)
    const row = rows().find((r) => matches(r, where))
    if (!row) throw notFound()
    return Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)))
  })
  mockDb[model].delete.mockImplementation(async ({ where }: { where: Where }) => {
    const index = rows().findIndex((r) => matches(r, where))
    if (index < 0) throw notFound()
    return rows().splice(index, 1)[0]
  })
}

beforeEach(() => {
  seasons = [
    { id: 's-mine', propertyId: 'mine', roomId: null, name: 'Mine', pricePerNight: 100 },
    { id: 's-theirs', propertyId: 'theirs', roomId: null, name: 'Theirs', pricePerNight: 200 },
  ]
  rules = [
    { id: 'r-mine', propertyId: 'mine', type: 'LONG_STAY_DISCOUNT', value: 10, isPercentage: true },
    { id: 'r-theirs', propertyId: 'theirs', type: 'WEEKEND_MARKUP', value: 10, isPercentage: true },
  ]
  table(() => seasons, 'seasonalPrice', SEASON_FIELDS)
  table(() => rules, 'pricingRule', ['value', 'isPercentage'])
  mockDb.seasonalPrice.findFirst.mockImplementation(async ({ where }: { where: Where }) =>
    // Only the own-row lookup is exercised here: the overlap query (date filters) finds nothing
    'startDate' in where ? null : (seasons.find((r) => matches(r, where)) ?? null),
  )
  // A transaction that throws leaves no trace
  ;(db.$transaction as jest.Mock).mockImplementation(async (run: (tx: unknown) => unknown) => {
    const before = rules.map((r) => ({ ...r }))
    try {
      return await run(db)
    } catch (error) {
      rules.splice(0, rules.length, ...before)
      throw error
    }
  })
  mockDb.property.findUnique.mockResolvedValue({ ownerId: 'me' })
  mockDb.room.findFirst.mockImplementation(async ({ where }: { where: Where }) =>
    matches({ id: 'room-mine', propertyId: 'mine' }, where) ? { id: 'room-mine' } : null,
  )
  mockDb.seasonalPrice.create.mockClear()
  mockDb.pricingRule.create.mockClear()
  jest.spyOn(console, 'error').mockImplementation(() => {})
})

const missing = { data: null, error: 'Pricing entry not found.', status: 404 }

describe("another owner's entries", () => {
  it.each([
    ['seasonal', 's-theirs', { kind: 'seasonal' as const, pricePerNight: 1 }],
    ['seasonal', 'unknown', { kind: 'seasonal' as const, pricePerNight: 1 }],
    ['rule', 'r-theirs', { kind: 'rule' as const, value: 1 }],
    ['rule', 'unknown', { kind: 'rule' as const, value: 1 }],
  ])('cannot update %s %s', async (_kind, id, data) => {
    const before = JSON.stringify([seasons, rules])
    await expect(updatePricingEntry(id, data, 'mine', 'me', 'OWNER')).resolves.toEqual(missing)
    expect(JSON.stringify([seasons, rules])).toBe(before)
  })

  it.each([
    ['seasonal', 's-theirs'],
    ['seasonal', 'unknown'],
    ['rule', 'r-theirs'],
    ['rule', 'unknown'],
  ])('cannot delete %s %s', async (kind, id) => {
    const before = JSON.stringify([seasons, rules])
    await expect(deletePricingEntry(id, kind, 'mine', 'me', 'OWNER')).resolves.toEqual(missing)
    expect(JSON.stringify([seasons, rules])).toBe(before)
  })

  it.each([
    { kind: 'seasonal' as const, name: 'x', startDate: '2027-01-01', endDate: '2027-01-05', pricePerNight: 1, roomId: 'room-theirs' },
    { kind: 'rule' as const, type: 'MINIMUM_PRICE' as const, value: 1, isPercentage: false, roomId: 'room-theirs' },
  ])('cannot create a $kind entry on a foreign room', async (data) => {
    await expect(createPricingEntry('mine', data, 'me', 'OWNER')).resolves.toEqual({ data: null, error: 'Room not found.', status: 404 })
    expect(mockDb.seasonalPrice.create).not.toHaveBeenCalled()
    expect(mockDb.pricingRule.create).not.toHaveBeenCalled()
  })

  it('cannot move an own season to a foreign room', async () => {
    const result = await updatePricingEntry('s-mine', { kind: 'seasonal', roomId: 'room-theirs' }, 'mine', 'me', 'OWNER')
    expect(result).toEqual({ data: null, error: 'Room not found.', status: 404 })
    expect(seasons[0].roomId).toBeNull()
  })
})

describe('own entries', () => {
  it('updates a season without sending kind to Prisma', async () => {
    const result = await updatePricingEntry('s-mine', { kind: 'seasonal', pricePerNight: 150, roomId: 'room-mine' }, 'mine', 'me', 'OWNER')
    expect(result.error).toBeNull()
    expect(seasons[0]).toMatchObject({ pricePerNight: 150, roomId: 'room-mine' })
  })

  it('updates and deletes a rule and a season', async () => {
    expect((await updatePricingEntry('r-mine', { kind: 'rule', value: 20 }, 'mine', 'me', 'OWNER')).error).toBeNull()
    expect(rules[0].value).toBe(20)
    expect((await deletePricingEntry('r-mine', 'rule', 'mine', 'me', 'OWNER')).error).toBeNull()
    expect((await deletePricingEntry('s-mine', 'seasonal', 'mine', 'me', 'OWNER')).error).toBeNull()
    expect([seasons.length, rules.length]).toEqual([1, 1])
  })

  const capped = { data: null, error: 'A percentage discount cannot exceed 100.', status: 400 }

  it.each([
    ['value alone on a percentage', { value: 10, isPercentage: true }, { value: 150 }],
    ['isPercentage alone on a fixed 500', { value: 500, isPercentage: false }, { isPercentage: true }],
    ['both together', { value: 10, isPercentage: false }, { value: 101, isPercentage: true }],
  ])('cannot push a percentage long-stay discount over 100: %s', async (_name, stored, patch) => {
    Object.assign(rules[0], stored)
    const result = await updatePricingEntry('r-mine', { kind: 'rule', ...patch }, 'mine', 'me', 'OWNER')
    expect(result).toEqual(capped)
    expect(rules[0]).toMatchObject(stored)
  })

  it.each([
    ['exactly 100 percent', { value: 10, isPercentage: true }, { value: 100 }],
    ['a fixed amount over 100', { value: 10, isPercentage: false }, { value: 500 }],
    ['switching a stored 500 percent to fixed', { value: 500, isPercentage: true }, { isPercentage: false }],
  ])('allows %s', async (_name, stored, patch) => {
    Object.assign(rules[0], stored)
    const result = await updatePricingEntry('r-mine', { kind: 'rule', ...patch }, 'mine', 'me', 'OWNER')
    expect(result.error).toBeNull()
    expect(rules[0]).toMatchObject({ ...stored, ...patch })
  })
})
