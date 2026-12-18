import { bedsKey, roomNameKey, BEDS_KEYS, ROOM_NAME_KEYS } from '../roomLabels'

describe('roomLabels — DB Portuguese values → i18n keys', () => {
  it('maps the seeded room names', () => {
    expect(roomNameKey('Casa completa')).toBe('whole')
    expect(roomNameKey('Quarto 1')).toBe('room1')
    expect(roomNameKey('Quarto 2')).toBe('room2')
    expect(roomNameKey('Quarto 3')).toBe('room3')
    expect(roomNameKey('Quarto 4')).toBe('room4')
  })

  it('maps the seeded bedsList values', () => {
    expect(bedsKey('1 cama de casal')).toBe('double')
    expect(bedsKey('2 camas de solteiro')).toBe('twin')
    expect(bedsKey('1 cama de casal + 3 quartos com 2 camas de solteiro')).toBe('whole')
  })

  it('returns undefined (raw fallback) for unknown, edited or empty values', () => {
    expect(roomNameKey('Suite Master')).toBeUndefined()
    expect(roomNameKey('quarto 1')).toBeUndefined()
    expect(roomNameKey(' Quarto 1 ')).toBeUndefined()
    expect(bedsKey('2 camas de casal')).toBeUndefined()
    expect(bedsKey(null)).toBeUndefined()
    expect(bedsKey(undefined)).toBeUndefined()
    expect(bedsKey('')).toBeUndefined()
  })

  it('has no duplicate keys (injective maps)', () => {
    expect(new Set(Object.values(ROOM_NAME_KEYS)).size).toBe(Object.keys(ROOM_NAME_KEYS).length)
    expect(new Set(Object.values(BEDS_KEYS)).size).toBe(Object.keys(BEDS_KEYS).length)
  })
})
