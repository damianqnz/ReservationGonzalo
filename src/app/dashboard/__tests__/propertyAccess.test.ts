import { resolvePropertyAccess } from '@/domains/property/lib/propertyAccess'

const property = { ownerId: 'owner-1' }

describe('property hub ownership guard (S5)', () => {
  it('requires a session', () => {
    expect(resolvePropertyAccess(null, property)).toBe('login')
    expect(resolvePropertyAccess(undefined, property)).toBe('login')
  })

  it('returns not_found when the property does not exist', () => {
    expect(resolvePropertyAccess({ id: 'owner-1', role: 'OWNER' }, null)).toBe('not_found')
  })

  it('lets an owner manage their own property', () => {
    expect(resolvePropertyAccess({ id: 'owner-1', role: 'OWNER' }, property)).toBe('ok')
  })

  it('blocks an owner from another owner property', () => {
    expect(resolvePropertyAccess({ id: 'owner-2', role: 'OWNER' }, property)).toBe('forbidden')
  })

  it('blocks non-owner roles even for their own id', () => {
    expect(resolvePropertyAccess({ id: 'owner-1', role: 'USER' }, property)).toBe('forbidden')
  })

  it('lets an admin manage any property', () => {
    expect(resolvePropertyAccess({ id: 'admin-1', role: 'ADMIN' }, property)).toBe('ok')
  })
})
