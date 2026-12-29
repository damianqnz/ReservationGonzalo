export type PropertyAccessResult = 'ok' | 'login' | 'not_found' | 'forbidden'

interface SessionUser {
  id: string
  role?: string | null
}

interface OwnedProperty {
  ownerId: string
}

/**
 * Ownership guard shared by host property pages.
 * ADMIN manages every property; OWNER only their own; any other role is rejected.
 */
export function resolvePropertyAccess(
  user: SessionUser | null | undefined,
  property: OwnedProperty | null | undefined,
): PropertyAccessResult {
  if (!user) return 'login'
  if (!property) return 'not_found'
  if (user.role !== 'OWNER' && user.role !== 'ADMIN') return 'forbidden'
  if (user.role === 'OWNER' && property.ownerId !== user.id) return 'forbidden'
  return 'ok'
}
