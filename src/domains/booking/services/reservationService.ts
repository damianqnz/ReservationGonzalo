import { randomInt } from 'crypto'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { BookingStatus, BookingSource, PaymentStatus, PropertyStatus } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import { checkAvailability, checkRoomAvailability } from '@/domains/booking/services/availabilityService'
import { calculateTotalPrice } from '@/domains/pricing/services/pricingService'
import type { CreateReservationInput, CreateManualBookingInput } from '@/domains/booking/types'

export type { CreateReservationInput, CreateManualBookingInput }

// ─── Constants ───────────────────────────────────────────────────────────────

const PENDING_EXPIRY_MINUTES = 15

const BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  guestName: true,
  guestEmail: true,
  guestCount: true,
  totalPrice: true,
  currency: true,
  status: true,
  property: {
    select: {
      id: true,
      title: true,
      slug: true,
      address: true,
      city: true,
      country: true,
      checkInTime: true,
      checkOutTime: true,
      cancellationPolicy: true,
      images: {
        where: { isCover: true },
        select: { url: true, alt: true },
        take: 1,
      },
    },
  },
  room: {
    select: {
      id: true,
      name: true,
      type: true,
    },
  },
} as const

// ─── Helpers ─────────────────────────────────────────────────────────────────

function normalizeDate(d: Date): Date {
  const normalized = new Date(d)
  normalized.setUTCHours(0, 0, 0, 0)
  return normalized
}

function nightsBetween(start: Date, end: Date): number {
  const diff = end.getTime() - start.getTime()
  return Math.ceil(diff / (1000 * 60 * 60 * 24))
}

const CONFIRMATION_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

/** Generates a confirmation code in RG-XXXXXX format (6 uppercase alphanumeric chars) using the CSPRNG. */
export function generateConfirmationCode(): string {
  let code = 'RG-'
  for (let i = 0; i < 6; i++) {
    code += CONFIRMATION_CHARS.charAt(randomInt(CONFIRMATION_CHARS.length))
  }
  return code
}

const CONFIRMATION_CODE_ATTEMPTS = 5

/** Generates a confirmation code not used by any booking, retrying on collision. */
async function generateUniqueConfirmationCode(tx: Prisma.TransactionClient): Promise<string> {
  for (let attempt = 0; attempt < CONFIRMATION_CODE_ATTEMPTS; attempt++) {
    const confirmationCode = generateConfirmationCode()
    const exists = await tx.booking.findUnique({ where: { confirmationCode }, select: { id: true } })
    if (!exists) return confirmationCode
  }
  throw new Error('Could not generate a unique confirmation code')
}

/**
 * Serialises booking creation per property: a transaction-scoped advisory lock, released
 * on commit/rollback. Must be the first statement of the transaction, before the conflict check.
 */
async function lockPropertyForBooking(tx: Prisma.TransactionClient, propertyId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${propertyId}))`
}


// ─── Service ──────────────────────────────────────────────────────────────────

/**
 * Creates a new reservation with PENDING status.
 * Performs availability check, price calculation and validation.
 */
export async function createReservation(input: CreateReservationInput) {
  const checkIn = normalizeDate(input.checkIn)
  const checkOut = normalizeDate(input.checkOut)
  const nights = nightsBetween(checkIn, checkOut)

  if (nights <= 0) {
    throw new Error('Check-out must be after check-in')
  }

  // Fetch property constraints
  const property = await db.property.findUnique({
    where: { id: input.propertyId },
    select: {
      status: true,
      maxGuests: true,
      minNights: true,
      maxNights: true,
      cleaningFee: true,
      securityDeposit: true,
      currency: true,
    },
  })

  if (!property) {
    throw new Error('Property not found')
  }

  const room = input.roomId
    ? await db.room.findFirst({ where: { id: input.roomId, propertyId: input.propertyId }, select: { id: true, maxGuests: true, type: true } })
    : null

  if (input.roomId && !room) {
    throw new Error('Room not found in this property')
  }

  if (property.status !== PropertyStatus.ACTIVE) {
    throw new Error('Property is not available for booking')
  }

  const maxGuests = room ? room.maxGuests : property.maxGuests
  if (input.guestCount > maxGuests) {
    throw new Error(`This option allows a maximum of ${maxGuests} guest(s)`)
  }

  if (nights < property.minNights) {
    throw new Error(`Minimum stay is ${property.minNights} night(s)`)
  }

  if (nights > property.maxNights) {
    throw new Error(`Maximum stay is ${property.maxNights} night(s)`)
  }

  // Soft availability check (outside transaction — fast path)
  const available = input.roomId
    ? await checkRoomAvailability(input.roomId, checkIn, checkOut)
    : await checkAvailability(input.propertyId, checkIn, checkOut)

  if (!available) {
    throw new Error('The selected option is not available for these dates')
  }

  // Pricing calculation via pricingService (handles seasonal prices, weekend markup, long-stay discount)
  const pricing = await calculateTotalPrice(
    input.propertyId,
    input.roomId ?? null,
    checkIn,
    checkOut
  )

  const effectivePricePerNight = pricing.pricePerNight
  const totalPrice = pricing.totalPrice + property.cleaningFee + property.securityDeposit

  const expiresAt = new Date(Date.now() + PENDING_EXPIRY_MINUTES * 60 * 1000)

  return db.$transaction(async (tx) => {
    await lockPropertyForBooking(tx, input.propertyId)

    // Hard availability re-check inside transaction
    const conflict = await tx.booking.findFirst({
      where: {
        ...roomConflictWhere(input.propertyId, input.roomId ?? null, room?.type ?? null),
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        checkIn: { lt: checkOut },
        checkOut: { gt: checkIn },
      },
      select: { id: true },
    })

    if (conflict) {
      throw new Error('The selected option is not available for these dates')
    }

    // S14 — a whole-house booking writes RoomBlockedDate rows on its sibling rooms;
    // the individual-room re-check must honour them inside the transaction too.
    if (input.roomId && room?.type !== 'ENTIRE_PLACE') {
      const blocked = await tx.roomBlockedDate.findFirst({
        where: { roomId: input.roomId, date: { gte: checkIn, lt: checkOut } },
        select: { id: true },
      })
      if (blocked) {
        throw new Error('The selected option is not available for these dates')
      }
    }

    const confirmationCode = await generateUniqueConfirmationCode(tx)

    const booking = await tx.booking.create({
      data: {
        propertyId: input.propertyId,
        roomId: input.roomId,
        confirmationCode,
        guestName: input.guestName,
        guestEmail: input.guestEmail,
        guestPhone: input.guestPhone,
        guestCount: input.guestCount,
        guestMessage: input.guestMessage,
        checkIn,
        checkOut,
        nights,
        pricePerNight: effectivePricePerNight,
        cleaningFee: property.cleaningFee,
        securityDeposit: property.securityDeposit,
        totalPrice,
        currency: property.currency,
        status: BookingStatus.PENDING,
        expiresAt,
        guestCountry: input.guestCountry,
        acceptedTerms: input.acceptedTerms ?? false,
        acceptedPrivacy: input.acceptedPrivacy ?? false,
        acceptedMarketing: input.acceptedMarketing ?? false,
        termsAcceptedAt: input.acceptedTerms ? new Date() : null,
      },
      select: BOOKING_SELECT,
    })

    // If booking entire place, block all other rooms
    if (room?.type === 'ENTIRE_PLACE') {
      await blockAllRoomsForDates(tx, input.propertyId, room.id, checkIn, checkOut)
    }

    return booking
  }).then(async (booking) => {
    // Mark matching SearchEvents as converted. Analytics only: awaited so it is not lost when
    // a serverless function freezes, but a failure is logged and never fails the booking.
    if (input.sessionId) {
      try {
        await db.searchEvent.updateMany({
          where: {
            sessionId: input.sessionId,
            convertedToBooking: false,
            propertyId: input.propertyId,
          },
          data: {
            convertedToBooking: true,
            bookingId: booking.id,
          },
        })
      } catch (error) {
        logError('reservationService searchEvent conversion', error, { bookingId: booking.id })
      }
    }
    return booking
  })
}

/**
 * Lists reservations with optional filters, always scoped to the caller:
 * `ownerId` restricts to that owner's properties, `null` means unscoped (ADMIN).
 */
export async function listReservations(
  filters: { propertyId?: string; guestEmail?: string; status?: BookingStatus },
  ownerId: string | null,
) {
  return db.booking.findMany({
    where: {
      ...(ownerId && { property: { ownerId } }),
      ...(filters.propertyId && { propertyId: filters.propertyId }),
      ...(filters.guestEmail && { guestEmail: filters.guestEmail }),
      ...(filters.status && { status: filters.status }),
    },
    orderBy: { createdAt: 'desc' },
    select: BOOKING_SELECT,
  })
}

/**
 * Retrieves a reservation by ID with its details.
 * With `ownerId`, only a booking of that owner's properties is returned (otherwise null).
 */
export async function getReservation(id: string, ownerId?: string) {
  return db.booking.findFirst({
    where: { id, ...(ownerId && { property: { ownerId } }) },
    select: BOOKING_SELECT,
  })
}

/**
 * Cancels a reservation.
 */
export async function cancelReservation(id: string) {
  return db.$transaction(async (tx) => {
    const previous = await tx.booking.findUnique({ where: { id }, select: { status: true } })
    const cancelled = await tx.booking.update({
      where: { id },
      data: { status: BookingStatus.CANCELLED },
      select: BOOKING_SELECT,
    })

    // Release the whole-house blocks only on the transition into CANCELLED
    if (previous?.status !== BookingStatus.CANCELLED) {
      await releaseRoomsForCancelledBooking(tx, cancelled)
    }

    return { id: cancelled.id }
  })
}

/**
 * Cancels a reservation only if it is still PENDING (conditional update, so a
 * stale payment_failed event can never cancel a CONFIRMED booking). Runs on the
 * caller's transaction client; returns whether a booking was cancelled.
 */
export async function cancelPendingReservation(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  const { count } = await tx.booking.updateMany({
    where: { id, status: BookingStatus.PENDING },
    data: { status: BookingStatus.CANCELLED },
  })
  if (count === 0) return false

  const cancelled = await tx.booking.findUnique({ where: { id }, select: BOOKING_SELECT })
  if (cancelled) await releaseRoomsForCancelledBooking(tx, cancelled)
  return true
}

/**
 * Updates a reservation's basic fields (status, notes, etc.)
 */
export async function updateReservation(id: string, data: Record<string, unknown>) {
  return db.$transaction(async (tx) => {
    const previous = await tx.booking.findUnique({ where: { id }, select: { status: true } })
    const booking = await tx.booking.update({
      where: { id },
      data: data as Prisma.BookingUpdateInput,
      select: BOOKING_SELECT,
    })

    // Release the whole-house blocks only on the transition into CANCELLED
    if (booking.status === BookingStatus.CANCELLED && previous?.status !== BookingStatus.CANCELLED) {
      await releaseRoomsForCancelledBooking(tx, booking)
    }

    return booking
  })
}

// ─── Manual booking ──────────────────────────────────────────────────────────


/**
 * Creates a manual booking (CONFIRMED, source: MANUAL, no Stripe payment).
 * Confirmation code format: RG-XXXXXX.
 */
export async function createManualBooking(input: CreateManualBookingInput) {
  const checkIn  = normalizeDate(input.checkIn)
  const checkOut = normalizeDate(input.checkOut)
  const nights   = nightsBetween(checkIn, checkOut)

  if (nights <= 0) {
    throw new Error('A data de check-out deve ser posterior à de check-in.')
  }

  // Check availability
  const available = input.roomId
    ? await checkRoomAvailability(input.roomId, checkIn, checkOut)
    : await checkAvailability(input.propertyId, checkIn, checkOut)

  if (!available) {
    throw new Error('Não há disponibilidade para as datas selecionadas.')
  }

  const totalPrice =
    input.pricePerNight * nights + input.cleaningFee + input.securityDeposit

  return db.$transaction(async (tx) => {
    await lockPropertyForBooking(tx, input.propertyId)

    // Hard re-check inside transaction (symmetric, S14)
    const roomType = input.roomId
      ? ((await tx.room.findUnique({ where: { id: input.roomId }, select: { type: true } }))?.type ?? null)
      : null
    const conflict = await tx.booking.findFirst({
      where: {
        ...roomConflictWhere(input.propertyId, input.roomId ?? null, roomType),
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        checkIn:  { lt: checkOut },
        checkOut: { gt: checkIn },
      },
      select: { id: true },
    })
    if (conflict) throw new Error('Não há disponibilidade para as datas selecionadas.')

    if (input.roomId && roomType !== 'ENTIRE_PLACE') {
      const blocked = await tx.roomBlockedDate.findFirst({
        where: { roomId: input.roomId, date: { gte: checkIn, lt: checkOut } },
        select: { id: true },
      })
      if (blocked) throw new Error('Não há disponibilidade para as datas selecionadas.')
    }

    const confirmationCode = await generateUniqueConfirmationCode(tx)

    const booking = await tx.booking.create({
      data: {
        propertyId:      input.propertyId,
        roomId:          input.roomId          ?? null,
        confirmationCode,
        guestName:       input.guestName,
        guestEmail:      input.guestEmail,
        guestPhone:      input.guestPhone       ?? null,
        guestCountry:    input.guestCountry     ?? null,
        guestCount:      input.guestCount,
        guestMessage:    input.guestMessage     ?? null,
        ownerNotes:      input.ownerNotes       ?? null,
        checkIn,
        checkOut,
        nights,
        pricePerNight:   input.pricePerNight,
        cleaningFee:     input.cleaningFee,
        securityDeposit: input.securityDeposit,
        totalPrice,
        status:          BookingStatus.CONFIRMED,
        paymentStatus:   input.paymentStatus as PaymentStatus,
        source:          BookingSource.MANUAL,
        expiresAt:       null,
        acceptedTerms:   false,
        acceptedPrivacy: false,
      },
      select: {
        id: true,
        confirmationCode: true,
        guestName: true,
        checkIn: true,
        checkOut: true,
        nights: true,
        totalPrice: true,
        status: true,
        source: true,
      },
    })

    // Block other rooms if ENTIRE_PLACE
    if (input.roomId) {
      const room = await tx.room.findUnique({ where: { id: input.roomId }, select: { type: true } })
      if (room?.type === 'ENTIRE_PLACE') {
        await blockAllRoomsForDates(tx, input.propertyId, input.roomId, checkIn, checkOut)
      }
    }

    return booking
  })
}

/**
 * Blocks all active rooms in a property for a date range, excluding one room.
 * Used when the entire place is booked.
 */
const ENTIRE_PLACE_BLOCK_REASON = 'Entire place booked'

/**
 * Conflict predicate for the in-transaction hard re-check (S14).
 * A whole-house booking conflicts with its own room and with every sibling
 * room; an individual room conflicts with itself and with the whole-house
 * unit. A booking without a room conflicts on the property.
 */
function roomConflictWhere(propertyId: string, roomId: string | null, roomType: string | null) {
  if (!roomId) return { propertyId, roomId: null }
  if (roomType === 'ENTIRE_PLACE') {
    return {
      OR: [
        { roomId },
        { room: { propertyId, type: { not: 'ENTIRE_PLACE' as const }, status: 'ACTIVE' as const } },
      ],
    }
  }
  return {
    OR: [
      { roomId },
      { room: { propertyId, type: 'ENTIRE_PLACE' as const, status: 'ACTIVE' as const } },
    ],
  }
}

/**
 * Releases the room blocks created when a whole-house booking was made.
 * No-op for bookings of an individual room or of the property itself.
 */
async function releaseRoomsForCancelledBooking(
  tx: Prisma.TransactionClient,
  booking: { checkIn: Date; checkOut: Date; property: { id: string }; room: { id: string; type: string } | null }
) {
  if (booking.room?.type !== 'ENTIRE_PLACE') return

  await tx.roomBlockedDate.deleteMany({
    where: {
      room: { propertyId: booking.property.id, id: { not: booking.room.id } },
      date: { gte: booking.checkIn, lt: booking.checkOut },
      reason: ENTIRE_PLACE_BLOCK_REASON,
    },
  })
}

async function blockAllRoomsForDates(
  tx: Prisma.TransactionClient,
  propertyId: string,
  excludeRoomId: string,
  checkIn: Date,
  checkOut: Date
) {
  const rooms = await tx.room.findMany({
    where: {
      propertyId,
      id: { not: excludeRoomId },
      status: 'ACTIVE',
    },
    select: { id: true },
  })

  // Create blocks for each room for each date in range
  const blocks = []
  const cursor = new Date(checkIn)
  while (cursor < checkOut) {
    for (const room of rooms) {
      blocks.push({
        roomId: room.id,
        date: new Date(cursor),
        reason: ENTIRE_PLACE_BLOCK_REASON,
      })
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }

  if (blocks.length > 0) {
    await tx.roomBlockedDate.createMany({
      data: blocks,
    })
  }
}
