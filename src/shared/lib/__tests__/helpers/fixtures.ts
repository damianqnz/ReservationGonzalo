import { resetTables } from './fakeDb'

/** Two owners (o1, o2), one property each, with a room, a booking, blocks and images. */
export function seedTwoOwners(): void {
  resetTables({
    property: [
      { id: 'p1', ownerId: 'o1', slug: 'casa-a', title: 'Casa A' },
      { id: 'p2', ownerId: 'o2', slug: 'casa-b', title: 'Casa B' },
    ],
    room: [
      { id: 'r1', propertyId: 'p1', name: 'Room 1', type: 'DOUBLE' },
      { id: 'r2', propertyId: 'p2', name: 'Room 2', type: 'DOUBLE' },
    ],
    booking: [
      {
        id: 'b1', confirmationCode: 'RG-AAAAAA', propertyId: 'p1', roomId: null, guestName: 'Ana A', guestEmail: 'ana@a.com',
        guestPhone: '+351911111111', guestCountry: 'PT', acceptedMarketing: true,
        totalPrice: 100, source: 'WEBSITE', status: 'CONFIRMED',
        checkIn: new Date('2026-05-01T00:00:00Z'), ownerNotes: null,
      },
      {
        id: 'b2', confirmationCode: 'RG-BBBBBB', propertyId: 'p2', roomId: null, guestName: 'Bruno B', guestEmail: 'bruno@b.com',
        guestPhone: null, guestCountry: 'ES', acceptedMarketing: false,
        totalPrice: 200, source: 'AIRBNB', status: 'CONFIRMED',
        checkIn: new Date('2026-06-01T00:00:00Z'), ownerNotes: null,
      },
    ],
    blockedDate: [
      { id: 'bd1', propertyId: 'p1', date: new Date('2026-07-01T00:00:00Z') },
      { id: 'bd2', propertyId: 'p2', date: new Date('2026-07-01T00:00:00Z') },
    ],
    roomBlockedDate: [
      { id: 'rbd1', roomId: 'r1', date: new Date('2026-07-02T00:00:00Z') },
      { id: 'rbd2', roomId: 'r2', date: new Date('2026-07-02T00:00:00Z') },
    ],
    propertyImage: [
      { id: 'pi1', propertyId: 'p1', publicId: 'properties/casa-a/img1' },
      { id: 'pi2', propertyId: 'p2', publicId: 'properties/casa-b/img2' },
    ],
    roomImage: [
      { id: 'ri1', roomId: 'r1', publicId: 'properties/casa-a/rooms/r1/img3' },
      { id: 'ri2', roomId: 'r2', publicId: 'properties/casa-b/rooms/r2/img4' },
    ],
  })
}

export const owner1 = { id: 'o1', role: 'OWNER', email: 'o1@x.com' }
export const owner2 = { id: 'o2', role: 'OWNER', email: 'o2@x.com' }
export const admin = { id: 'a1', role: 'ADMIN', email: 'a@x.com' }
export const guest = { id: 'g1', role: 'GUEST', email: 'g@x.com' }
