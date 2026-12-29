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
