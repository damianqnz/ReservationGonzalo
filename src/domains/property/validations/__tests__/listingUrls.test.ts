import { updatePropertySchema } from '../propertySchema'

describe('updatePropertySchema — listing URLs (S5)', () => {
  it('accepts https airbnb.* URLs (with or without subdomain) for airbnbUrl', () => {
    for (const url of [
      'https://www.airbnb.com/rooms/12345',
      'https://airbnb.com/rooms/12345',
      'https://airbnb.pt/rooms/12345',
      'https://m.airbnb.es/rooms/12345',
      'https://airbnb.co.uk/rooms/12345',
    ]) {
      const parsed = updatePropertySchema.safeParse({ airbnbUrl: url })
      expect(parsed.success).toBe(true)
      if (parsed.success) expect(parsed.data.airbnbUrl).toBe(url)
    }
  })

  it('accepts https booking.com URLs (with or without subdomain) for bookingUrl', () => {
    for (const url of [
      'https://www.booking.com/hotel/pt/casa-mo.html',
      'https://booking.com/hotel/pt/casa-mo.html',
      'https://secure.booking.com/hotel/pt/casa-mo.html',
    ]) {
      const parsed = updatePropertySchema.safeParse({ bookingUrl: url })
      expect(parsed.success).toBe(true)
      if (parsed.success) expect(parsed.data.bookingUrl).toBe(url)
    }
  })

  it('rejects http (https only) for both fields', () => {
    const airbnb = updatePropertySchema.safeParse({ airbnbUrl: 'http://www.airbnb.com/rooms/1' })
    expect(airbnb.success).toBe(false)
    if (!airbnb.success) {
      expect(airbnb.error.issues[0].path).toEqual(['airbnbUrl'])
      expect(airbnb.error.issues[0].message).toMatch(/https/i)
    }

    const booking = updatePropertySchema.safeParse({ bookingUrl: 'http://www.booking.com/hotel/1' })
    expect(booking.success).toBe(false)
    if (!booking.success) {
      expect(booking.error.issues[0].path).toEqual(['bookingUrl'])
      expect(booking.error.issues[0].message).toMatch(/https/i)
    }
  })

  it('rejects a host that is not the matching platform or its subdomain', () => {
    for (const value of [
      'https://www.booking.com/hotel/pt/casa-mo.html',
      'https://evil-airbnb.com/rooms/1',
      'https://airbnb.com.evil.com/rooms/1',
      'https://airbnb.com@evil.com/rooms/1',
    ]) {
      const parsed = updatePropertySchema.safeParse({ airbnbUrl: value })
      expect(parsed.success).toBe(false)
      if (!parsed.success) expect(parsed.error.issues[0].path).toEqual(['airbnbUrl'])
    }

    for (const value of [
      'https://www.airbnb.com/rooms/1',
      'https://notbooking.com/hotel/1',
      'https://booking.com.evil.com/hotel/1',
      'https://booking.pt/hotel/1',
    ]) {
      const parsed = updatePropertySchema.safeParse({ bookingUrl: value })
      expect(parsed.success).toBe(false)
      if (!parsed.success) expect(parsed.error.issues[0].path).toEqual(['bookingUrl'])
    }
  })

  it('rejects a value that is not a URL at all', () => {
    const parsed = updatePropertySchema.safeParse({ airbnbUrl: 'www.airbnb.com/rooms/1' })
    expect(parsed.success).toBe(false)
  })

  it('clears the field to null when empty, whitespace-only or null', () => {
    for (const value of ['', '   ', null]) {
      const parsed = updatePropertySchema.safeParse({ airbnbUrl: value, bookingUrl: value })
      expect(parsed.success).toBe(true)
      if (parsed.success) {
        expect(parsed.data.airbnbUrl).toBeNull()
        expect(parsed.data.bookingUrl).toBeNull()
      }
    }
  })

  it('leaves the fields untouched (undefined) when they are not sent', () => {
    const parsed = updatePropertySchema.safeParse({ title: 'Casa M&O' })
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.airbnbUrl).toBeUndefined()
      expect(parsed.data.bookingUrl).toBeUndefined()
    }
  })
})
