import { auth } from '@/shared/lib/auth'
import {
  requireSession,
  requireRole,
  assertPropertyAccess,
  assertRoomAccess,
  assertBookingAccess,
  assertBlockedDateAccess,
  assertImagePublicIdAccess,
  assertUploadFolderAccess,
  resolvePropertyFilter,
  type Guard,
} from '@/shared/lib/authz'
import { createPropertySchema } from '@/domains/property/validations/propertySchema'
import { db } from './helpers/fakeDb'
import { seedTwoOwners, owner1, owner2, admin, guest } from './helpers/fixtures'

jest.mock('@/shared/lib/auth', () => ({ auth: jest.fn() }))
jest.mock('@/shared/lib/db', () => jest.requireActual('./helpers/fakeDb'))

const mockAuth = auth as unknown as jest.Mock

async function denial(guard: Guard<object>): Promise<{ status: number; body: unknown } | null> {
  if (guard.ok) return null
  return { status: guard.response.status, body: await guard.response.json() }
}

beforeEach(() => {
  seedTwoOwners()
  mockAuth.mockReset()
})

describe('requireSession', () => {
  it('returns 401 { data: null, error } without a session', async () => {
    mockAuth.mockResolvedValue(null)
    expect(await denial(await requireSession())).toEqual({
      status: 401,
      body: { data: null, error: 'Unauthorized.' },
    })
  })

  it('returns 401 for a session without a user', async () => {
    mockAuth.mockResolvedValue({})
    expect((await denial(await requireSession()))?.status).toBe(401)
  })

  it('returns the user for a valid session', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    const guard = await requireSession()
    expect(guard.ok && guard.user).toEqual(owner1)
  })
})

describe('requireRole', () => {
  it('returns 401 without a session', async () => {
    mockAuth.mockResolvedValue(null)
    expect((await denial(await requireRole('OWNER')))?.status).toBe(401)
  })

  it('returns 403 { data: null, error } for a GUEST on an OWNER route', async () => {
    mockAuth.mockResolvedValue({ user: guest })
    expect(await denial(await requireRole('OWNER'))).toEqual({
      status: 403,
      body: { data: null, error: 'Forbidden.' },
    })
  })

  it('allows OWNER and ADMIN where OWNER is allowed', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await requireRole('OWNER')).ok).toBe(true)
    mockAuth.mockResolvedValue({ user: admin })
    expect((await requireRole('OWNER')).ok).toBe(true)
  })

  it('does not let an OWNER through an ADMIN-only route', async () => {
    mockAuth.mockResolvedValue({ user: owner1 })
    expect((await denial(await requireRole('ADMIN')))?.status).toBe(403)
    mockAuth.mockResolvedValue({ user: admin })
    expect((await requireRole('ADMIN')).ok).toBe(true)
  })
})

describe('ownership assertions', () => {
  const notFound = (what: string) => ({
    status: 404,
    body: { data: null, error: `${what} not found.` },
  })

  it('property: owner and admin pass, other owner and unknown id get the same 404', async () => {
    expect((await assertPropertyAccess(owner1, 'p1')).ok).toBe(true)
    expect((await assertPropertyAccess(admin, 'p2')).ok).toBe(true)
    expect(await denial(await assertPropertyAccess(owner1, 'p2'))).toEqual(notFound('Property'))
    expect(await denial(await assertPropertyAccess(owner1, 'nope'))).toEqual(notFound('Property'))
    expect(await denial(await assertPropertyAccess(admin, 'nope'))).toEqual(notFound('Property'))
  })

  it('room: resolved through its property', async () => {
    expect((await assertRoomAccess(owner1, 'r1')).ok).toBe(true)
    expect((await assertRoomAccess(admin, 'r2')).ok).toBe(true)
    expect(await denial(await assertRoomAccess(owner1, 'r2'))).toEqual(notFound('Room'))
    expect(await denial(await assertRoomAccess(owner1, 'nope'))).toEqual(notFound('Room'))
  })

  it('booking: resolved through its property', async () => {
    expect((await assertBookingAccess(owner1, 'b1')).ok).toBe(true)
    expect((await assertBookingAccess(admin, 'b2')).ok).toBe(true)
    expect(await denial(await assertBookingAccess(owner1, 'b2'))).toEqual(notFound('Reservation'))
    expect(await denial(await assertBookingAccess(owner1, 'nope'))).toEqual(notFound('Reservation'))
  })

  it('blocked date: both kinds resolve through the parent property', async () => {
    expect((await assertBlockedDateAccess(owner1, 'bd1', 'property')).ok).toBe(true)
    expect((await assertBlockedDateAccess(owner1, 'rbd1', 'room')).ok).toBe(true)
    expect((await assertBlockedDateAccess(admin, 'bd2', 'property')).ok).toBe(true)
    expect(await denial(await assertBlockedDateAccess(owner1, 'bd2', 'property'))).toEqual(notFound('Block'))
    expect(await denial(await assertBlockedDateAccess(owner1, 'rbd2', 'room'))).toEqual(notFound('Block'))
    // an id of the other kind is not a match
    expect((await assertBlockedDateAccess(owner1, 'bd1', 'room')).ok).toBe(false)
  })
})

describe('assertImagePublicIdAccess', () => {
  it('allows registered property and room images of the caller', async () => {
    expect((await assertImagePublicIdAccess(owner1, 'properties/casa-a/img1')).ok).toBe(true)
    expect((await assertImagePublicIdAccess(owner1, 'properties/casa-a/rooms/r1/img3')).ok).toBe(true)
  })

  it('rejects registered images that belong to another owner (404)', async () => {
    expect(await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-b/img2'))).toEqual({
      status: 404,
      body: { data: null, error: 'Image not found.' },
    })
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-b/rooms/r2/img4')))?.status).toBe(404)
  })

  it('lets an admin delete any registered image', async () => {
    expect((await assertImagePublicIdAccess(admin, 'properties/casa-b/img2')).ok).toBe(true)
  })

  it('allows an unregistered upload only under a property the caller owns', async () => {
    expect((await assertImagePublicIdAccess(owner1, 'properties/casa-a/fresh')).ok).toBe(true)
    expect((await assertImagePublicIdAccess(owner1, 'properties/casa-a/rooms/r1/fresh')).ok).toBe(true)
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-b/fresh')))?.status).toBe(404)
  })

  it('rejects publicIds outside the allowlisted prefix', async () => {
    expect((await denial(await assertImagePublicIdAccess(owner1, 'sample')))?.status).toBe(404)
    expect((await denial(await assertImagePublicIdAccess(admin, 'other-app/logo')))?.status).toBe(404)
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-a/../casa-b/x')))?.status).toBe(404)
  })
})

describe('assertUploadFolderAccess', () => {
  it('allows the property folder and room sub-folders of an owned property', async () => {
    expect((await assertUploadFolderAccess(owner1, 'properties/casa-a')).ok).toBe(true)
    expect((await assertUploadFolderAccess(owner1, 'properties/casa-a/rooms/r1')).ok).toBe(true)
    expect((await assertUploadFolderAccess(admin, 'properties/casa-b')).ok).toBe(true)
  })

  it('rejects a room folder whose room belongs to a different property', async () => {
    expect((await denial(await assertUploadFolderAccess(owner1, 'properties/casa-a/rooms/r2')))?.status).toBe(404)
  })

  it('rejects a folder under another owner’s property (404) and non-allowlisted prefixes (400)', async () => {
    expect((await denial(await assertUploadFolderAccess(owner1, 'properties/casa-b')))?.status).toBe(404)
    expect(await denial(await assertUploadFolderAccess(owner1, 'avatars'))).toEqual({
      status: 400,
      body: { data: null, error: 'Invalid folder.' },
    })
    expect((await denial(await assertUploadFolderAccess(admin, 'properties/../x')))?.status).toBe(400)
    expect((await denial(await assertUploadFolderAccess(owner1, 'properties/casa-a/../casa-b')))?.status).toBe(400)
  })
})

describe('resolvePropertyFilter', () => {
  it('is unscoped for an admin and honours a requested property', async () => {
    expect(await resolvePropertyFilter(admin)).toEqual({})
    expect(await resolvePropertyFilter(admin, 'p2')).toEqual({ propertyId: 'p2' })
  })

  it('scopes an owner to their properties', async () => {
    expect(await resolvePropertyFilter(owner1)).toEqual({ propertyId: { in: ['p1'] } })
    expect(await resolvePropertyFilter(owner1, 'p1')).toEqual({ propertyId: 'p1' })
  })

  it('returns null (empty result) when an owner asks for a property that is not theirs', async () => {
    expect(await resolvePropertyFilter(owner1, 'p2')).toBeNull()
    expect(await resolvePropertyFilter({ ...owner2, id: 'o-none' })).toBeNull()
  })
})

describe('orphan cleanup under other sub-folders of an owned property (L11 R3-003)', () => {
  it('lets the owner (and an admin) clean any unregistered upload under properties/<slug>/', async () => {
    for (const id of [
      'properties/casa-a/gallery/2026/fresh',
      'properties/casa-a/rooms/r1/extra/fresh',
      'properties/casa-a/rooms/gone-room/fresh',
    ]) {
      expect((await assertImagePublicIdAccess(owner1, id)).ok).toBe(true)
    }
    expect((await assertImagePublicIdAccess(admin, 'properties/casa-b/gallery/fresh')).ok).toBe(true)
  })

  it('still refuses other owners’ sub-folders, traversal, and ids without a file part', async () => {
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-b/gallery/fresh')))?.status).toBe(404)
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-a/gallery/../../casa-b/x')))?.status).toBe(404)
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/casa-a')))?.status).toBe(404)
    expect((await denial(await assertImagePublicIdAccess(owner1, 'properties/Casa-A/gallery/fresh')))?.status).toBe(404)
  })

  it('does not widen the upload allowlist: other sub-folders are still an invalid upload folder (400)', async () => {
    expect((await denial(await assertUploadFolderAccess(owner1, 'properties/casa-a/gallery')))?.status).toBe(400)
  })
})

describe('upload folder slug charset matches how slugs are generated (L11 R3-001)', () => {
  const slugOk = (slug: string) => createPropertySchema.shape.slug.safeParse(slug).success

  it('every slug the property validator accepts is a usable upload folder (never a 400)', async () => {
    for (const slug of ['casa-a', 'villa-2-quartos', '123', 'apartamento-moderno-lisboa-chiado']) {
      expect(slugOk(slug)).toBe(true)
      expect((await denial(await assertUploadFolderAccess(owner1, `properties/${slug}`)))?.status).not.toBe(400)
    }
  })

  it('uppercase and underscore slugs cannot be created, and their folders are rejected', async () => {
    for (const slug of ['Casa-A', 'casa_a']) {
      expect(slugOk(slug)).toBe(false)
      expect((await denial(await assertUploadFolderAccess(owner1, `properties/${slug}`)))?.status).toBe(400)
    }
  })
})

describe('fake db matching is as strict as Prisma (L11 R3-002)', () => {
  it('compares strings case-sensitively unless mode is insensitive', async () => {
    const byCode = (cond: object) => db.booking.findFirst({ where: { confirmationCode: cond } })
    expect(await byCode({ equals: 'RG-AAAAAA' })).toMatchObject({ id: 'b1' })
    expect(await byCode({ equals: 'rg-aaaaaa' })).toBeNull()
    expect(await byCode({ contains: 'rg-aaa' })).toBeNull()
    expect(await db.booking.findFirst({ where: { confirmationCode: 'rg-aaaaaa' } })).toBeNull()
    expect(await byCode({ equals: 'rg-aaaaaa', mode: 'insensitive' })).toMatchObject({ id: 'b1' })
    expect(await byCode({ contains: 'rg-aaa', mode: 'insensitive' })).toMatchObject({ id: 'b1' })
  })

  it('email comparisons stay case-insensitive where the query asks for it', async () => {
    const email = (cond: object) => db.booking.findFirst({ where: { guestEmail: cond } })
    expect(await email({ equals: 'ANA@A.COM', mode: 'insensitive' })).toMatchObject({ id: 'b1' })
    expect(await email({ equals: 'ANA@A.COM' })).toBeNull()
  })
})
