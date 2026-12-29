import { searchPropertySchema } from '../propertySchema'

describe('searchPropertySchema — guest bounds and breakdown (S5)', () => {
  it('bounds guests to a sane maximum', () => {
    expect(searchPropertySchema.safeParse({ guests: '50' }).success).toBe(true)
    expect(searchPropertySchema.safeParse({ guests: '51' }).success).toBe(false)
    expect(searchPropertySchema.safeParse({ guests: '0' }).success).toBe(false)
  })

  it('accepts adults and children and bounds each and their total', () => {
    expect(searchPropertySchema.safeParse({ adults: '2', children: '1' }).success).toBe(true)
    expect(searchPropertySchema.safeParse({ adults: '40', children: '20' }).success).toBe(false)
    expect(searchPropertySchema.safeParse({ adults: '0', children: '1' }).success).toBe(false)
    expect(searchPropertySchema.safeParse({ children: '1' }).success).toBe(false)
  })

  it('rejects a guests total that disagrees with adults + children', () => {
    expect(
      searchPropertySchema.safeParse({ guests: '4', adults: '2', children: '1' }).success,
    ).toBe(false)
    expect(
      searchPropertySchema.safeParse({ guests: '3', adults: '2', children: '1' }).success,
    ).toBe(true)
  })

  it('keeps legacy searches with only guests working', () => {
    expect(searchPropertySchema.safeParse({ guests: '3' }).success).toBe(true)
  })
})

describe('searchPropertySchema — real calendar days only (S10)', () => {
  it.each(['2027-02-30', '2027-13-01', 'garbage', '', '0'])('rejects the date %p', (value) => {
    expect(searchPropertySchema.safeParse({ checkIn: value, checkOut: '2027-03-05' }).success).toBe(false)
    expect(searchPropertySchema.safeParse({ checkIn: '2027-02-01', checkOut: value }).success).toBe(false)
  })

  it('still reads plain days and ISO date-times', () => {
    const parsed = searchPropertySchema.parse({ checkIn: '2028-02-29', checkOut: '2028-03-02T00:00:00.000Z' })
    expect(parsed.checkIn).toEqual(new Date('2028-02-29T00:00:00.000Z'))
    expect(parsed.checkOut).toEqual(new Date('2028-03-02T00:00:00.000Z'))
    expect(searchPropertySchema.parse({}).checkIn).toBeUndefined()
  })
})
