import { randomInt } from 'crypto'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { BookingStatus, BookingSource, PaymentStatus, RoomType } from '@/generated/prisma/client'
import type { Prisma } from '@/generated/prisma/client'
import { ACTIVE_BOOKING_STATUSES, evaluateBookingOption } from '@/domains/booking/services/availabilityService'
import type { BookingAvailabilityDecision } from '@/domains/booking/services/availabilityService'
import { calculateTotalPrice } from '@/domains/pricing/services/pricingService'
import { PaymentUnverifiedError } from '@/domains/payment/errors'
import { guestCountMatchesBreakdown } from '@/domains/booking/lib/guestBreakdown'
import type { CreateReservationInput, CreateManualBookingInput } from '@/domains/booking/types'
import { syncInvoiceWithBooking } from '@/domains/invoicing/services/invoiceCancellationService'

export type { CreateReservationInput, CreateManualBookingInput }

// ─── Constants ───────────────────────────────────────────────────────────────

const PENDING_EXPIRY_MINUTES = 15

/** Clean, route-mappable booking rule error (never a 500 for capacity/dates/room rules). */
export class ReservationRuleError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status: number) {
    super(message)
    this.name = 'ReservationRuleError'
    this.code = code
    this.status = status
  }
}

const BOOKING_SELECT = {
  id: true,
  confirmationCode: true,
  checkIn: true,
  checkOut: true,
  nights: true,
  guestName: true,
  guestEmail: true,
  guestCount: true,
  adults: true,
  children: true,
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

/** Translates the availability rule decision into the guest-facing clean error. */
function throwGuestAvailabilityError(decision: BookingAvailabilityDecision): never {
  switch (decision.reason) {
    case 'property_not_found':
      throw new ReservationRuleError('PROPERTY_NOT_FOUND', 'Property not found', 404)
    case 'property_inactive':
      throw new ReservationRuleError('PROPERTY_NOT_AVAILABLE', 'Property is not available for booking', 409)
    case 'room_required':
      throw new ReservationRuleError('ROOM_REQUIRED', 'A room must be selected for this property.', 400)
    case 'room_not_found':
      throw new ReservationRuleError('ROOM_NOT_FOUND', 'Room not found in this property', 404)
    case 'room_inactive':
      throw new ReservationRuleError('ROOM_NOT_AVAILABLE', 'Room is not available for booking', 409)
    case 'children_not_allowed':
      throw new ReservationRuleError(
        'CHILDREN_NOT_ALLOWED',
        'This property does not accept children',
        400,
      )
    case 'invalid_range':
      throw new ReservationRuleError('INVALID_RANGE', 'Check-out must be after check-in', 400)
    case 'capacity':
      throw new ReservationRuleError(
        'CAPACITY',
        `This option allows a maximum of ${decision.limit} guest(s)`,
        400,
      )
    case 'min_nights':
      throw new ReservationRuleError(
        'MIN_NIGHTS',
        `Minimum stay is ${decision.limit} night(s)`,
        400,
      )
    case 'max_nights':
      throw new ReservationRuleError(
        'MAX_NIGHTS',
        `Maximum stay is ${decision.limit} night(s)`,
        400,
      )
    default:
      throw new ReservationRuleError(
        'UNAVAILABLE',
        'The selected option is not available for these dates',
        409,
      )
  }
}

/** Translates the availability rule decision into the manual-booking Portuguese clean error. */
function throwManualAvailabilityError(decision: BookingAvailabilityDecision): never {
  switch (decision.reason) {
    case 'property_not_found':
      throw new ReservationRuleError('PROPERTY_NOT_FOUND', 'Propriedade não encontrada.', 404)
    case 'property_inactive':
      throw new ReservationRuleError('PROPERTY_NOT_AVAILABLE', 'A propriedade não está disponível para reserva.', 409)
    case 'room_required':
      throw new ReservationRuleError('ROOM_REQUIRED', 'É necessário selecionar um quarto.', 400)
    case 'room_not_found':
      throw new ReservationRuleError('ROOM_NOT_FOUND', 'Quarto não encontrado nesta propriedade.', 404)
    case 'room_inactive':
      throw new ReservationRuleError('ROOM_NOT_AVAILABLE', 'O quarto não está disponível para reserva.', 409)
    case 'children_not_allowed':
      throw new ReservationRuleError(
        'CHILDREN_NOT_ALLOWED',
        'Esta propriedade não aceita crianças.',
        400,
      )
    case 'invalid_range':
      throw new ReservationRuleError('INVALID_RANGE', 'A data de check-out deve ser posterior à de check-in.', 400)
    case 'capacity':
      throw new ReservationRuleError(
        'CAPACITY',
        `Esta opção permite um máximo de ${decision.limit} hóspede(s)`,
        400,
      )
    case 'min_nights':
      throw new ReservationRuleError(
        'MIN_NIGHTS',
        `Estadia mínima de ${decision.limit} noite(s).`,
        400,
      )
    case 'max_nights':
      throw new ReservationRuleError(
        'MAX_NIGHTS',
        `Estadia máxima de ${decision.limit} noite(s).`,
        400,
      )
    default:
      throw new ReservationRuleError(
        'UNAVAILABLE',
        'Não há disponibilidade para as datas selecionadas.',
        409,
      )
  }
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

/**
 * Enforces the S5 invariant: guestCount stays the total (adults + children).
 * Legacy payloads without adults/children are read as all adults and pass.
 */
function assertGuestBreakdown(
  input: { guestCount: number; adults?: number; children?: number },
  message: string,
) {
  if (!guestCountMatchesBreakdown(input)) {
    throw new ReservationRuleError('INVALID_GUEST_BREAKDOWN', message, 400)
  }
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
    throw new ReservationRuleError('INVALID_RANGE', 'Check-out must be after check-in', 400)
  }

  assertGuestBreakdown(input, 'guestCount must equal adults + children')

  // Single availability rule (S1/S2/S4/S5) — fast path before pricing.
  const decision = await evaluateBookingOption(db, {
    propertyId: input.propertyId,
    roomId: input.roomId,
    checkIn,
    checkOut,
    guestCount: input.guestCount,
    children: input.children ?? 0,
  })
  if (!decision.available) throwGuestAvailabilityError(decision)

  // Property fees/currency for pricing (the rule already validated existence/status).
  const property = await db.property.findUnique({
    where: { id: input.propertyId },
    select: {
      cleaningFee: true,
      securityDeposit: true,
      currency: true,
    },
  })
  if (!property) {
    throwGuestAvailabilityError({ available: false, reason: 'property_not_found' })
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

    // Hard availability re-check inside the advisory-lock transaction, through the same rule.
    const lockedDecision = await evaluateBookingOption(tx, {
      propertyId: input.propertyId,
      roomId: input.roomId,
      checkIn,
      checkOut,
      guestCount: input.guestCount,
      children: input.children ?? 0,
    })
    if (!lockedDecision.available) throwGuestAvailabilityError(lockedDecision)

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
        adults: input.adults ?? null,
        children: input.children ?? 0,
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
        guestLocale: input.guestLocale,
        acceptedTerms: input.acceptedTerms ?? false,
        acceptedPrivacy: input.acceptedPrivacy ?? false,
        acceptedMarketing: input.acceptedMarketing ?? false,
        termsAcceptedAt: input.acceptedTerms ? new Date() : null,
        ...(input.fiscal && {
          fiscalName: input.fiscal.name,
          fiscalTaxNumber: input.fiscal.taxNumber,
          fiscalAddress: input.fiscal.address,
          fiscalPostalCode: input.fiscal.postalCode,
          fiscalCity: input.fiscal.city,
          fiscalCountry: input.fiscal.country,
        }),
      },
      select: BOOKING_SELECT,
    })

    // If booking entire place, block all other rooms
    if (input.roomId && lockedDecision.unit?.type === RoomType.ENTIRE_PLACE) {
      await blockAllRoomsForDates(tx, input.propertyId, input.roomId, checkIn, checkOut)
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

/** The coupon discount already stored on a booking: what its payment is reduced by. */
export async function getStoredDiscount(id: string): Promise<number> {
  const booking = await db.booking.findUnique({ where: { id }, select: { discountAmount: true } })
  return booking?.discountAmount ?? 0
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
    await syncInvoiceWithBooking(tx, id)

    return { id: cancelled.id }
  })
}

/**
 * Cancels a reservation only if it is still PENDING and matches `guard` (one conditional
 * update, so a booking confirmed or changed meanwhile is never cancelled). Runs on the
 * caller's transaction client; returns whether a booking was cancelled.
 */
export async function cancelPendingReservation(
  tx: Prisma.TransactionClient,
  id: string,
  guard: Prisma.BookingWhereInput = {},
): Promise<boolean> {
  const { count } = await tx.booking.updateMany({
    where: { ...guard, id, status: BookingStatus.PENDING },
    data: { status: BookingStatus.CANCELLED },
  })
  if (count === 0) return false

  const cancelled = await tx.booking.findUnique({ where: { id }, select: BOOKING_SELECT })
  if (cancelled) await releaseRoomsForCancelledBooking(tx, cancelled)
  await syncInvoiceWithBooking(tx, id)
  return true
}

/**
 * Updates a reservation's basic fields (status, notes, etc.)
 *
 * Reactivating a cancelled booking back into an active status goes through the
 * same single availability rule, inside the same per-property advisory-lock
 * transaction as creation, and restores the whole-house sibling blocks on success.
 *
 * `voided` is the PaymentIntent cancelled before a cancellation: if checkout stored another
 * one meanwhile, nothing changes.
 */
export async function updateReservation(
  id: string,
  data: Record<string, unknown>,
  voided?: { paymentIntentId: string | null; refunded?: true },
) {
  const existing = await db.booking.findUnique({
    where: { id },
    select: { propertyId: true },
  })
  if (!existing) {
    throw new ReservationRuleError('NOT_FOUND', 'Reservation not found.', 404)
  }

  return db.$transaction(async (tx) => {
    await lockPropertyForBooking(tx, existing.propertyId)
    // Row lock: a payment or coupon cannot change the booking between this read and the write
    await tx.$executeRaw`SELECT 1 FROM "bookings" WHERE "id" = ${id} FOR UPDATE`

    const previous = await tx.booking.findUnique({
      where: { id },
      select: {
        status: true,
        propertyId: true,
        roomId: true,
        checkIn: true,
        checkOut: true,
        guestCount: true,
        children: true,
      },
    })
    if (!previous) {
      throw new ReservationRuleError('NOT_FOUND', 'Reservation not found.', 404)
    }

    const nextStatus = (data.status ?? previous.status) as BookingStatus
    const reactivating =
      !ACTIVE_BOOKING_STATUSES.includes(previous.status) &&
      ACTIVE_BOOKING_STATUSES.includes(nextStatus)

    if (reactivating) {
      const decision = await evaluateBookingOption(tx, {
        propertyId: previous.propertyId,
        roomId: previous.roomId,
        checkIn: previous.checkIn,
        checkOut: previous.checkOut,
        guestCount: previous.guestCount,
        children: previous.children ?? 0,
      })
      if (!decision.available) throwGuestAvailabilityError(decision)
    }

    // A booking the host puts back to PENDING is not an online hold: the sweep must leave it
    const changes =
      nextStatus === BookingStatus.PENDING && previous.status !== BookingStatus.PENDING
        ? { ...data, expiresAt: null }
        : data

    if (voided) {
      // Conditional write: it locks the row, so checkout cannot store a payable PaymentIntent after this
      const { count } = await tx.booking.updateMany({
        where: { id, paymentIntentId: voided.paymentIntentId },
        data: { status: BookingStatus.CANCELLED, ...(voided.refunded && { paymentStatus: PaymentStatus.REFUNDED }) },
      })
      if (count === 0) {
        throw new PaymentUnverifiedError()
      }
    }

    const booking = await tx.booking.update({
      where: { id },
      data: changes as Prisma.BookingUpdateInput,
      select: BOOKING_SELECT,
    })

    // After the write above: see syncInvoiceWithBooking
    if (data.status !== undefined || data.paymentStatus !== undefined) await syncInvoiceWithBooking(tx, id)

    // Release the whole-house blocks only on the transition into CANCELLED
    if (booking.status === BookingStatus.CANCELLED && previous.status !== BookingStatus.CANCELLED) {
      await releaseRoomsForCancelledBooking(tx, booking)
    }

    // Restore the sibling blocks on a legitimate reactivation, consistently with creation
    if (reactivating && booking.room?.type === RoomType.ENTIRE_PLACE) {
      await blockAllRoomsForDates(
        tx,
        booking.property.id,
        booking.room.id,
        booking.checkIn,
        booking.checkOut,
      )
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
    throw new ReservationRuleError(
      'INVALID_RANGE',
      'A data de check-out deve ser posterior à de check-in.',
      400,
    )
  }

  assertGuestBreakdown(input, 'O total de hóspedes deve ser igual a adultos + crianças.')

  // Single availability rule (S1/S2/S4/S5) — fast path.
  const decision = await evaluateBookingOption(db, {
    propertyId: input.propertyId,
    roomId: input.roomId,
    checkIn,
    checkOut,
    guestCount: input.guestCount,
    children: input.children ?? 0,
  })
  if (!decision.available) throwManualAvailabilityError(decision)

  const totalPrice =
    input.pricePerNight * nights + input.cleaningFee + input.securityDeposit

  return db.$transaction(async (tx) => {
    await lockPropertyForBooking(tx, input.propertyId)

    // Hard re-check inside the advisory-lock transaction, through the same rule.
    const lockedDecision = await evaluateBookingOption(tx, {
      propertyId: input.propertyId,
      roomId: input.roomId,
      checkIn,
      checkOut,
      guestCount: input.guestCount,
      children: input.children ?? 0,
    })
    if (!lockedDecision.available) throwManualAvailabilityError(lockedDecision)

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
        adults:          input.adults           ?? null,
        children:        input.children         ?? 0,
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
    if (input.roomId && lockedDecision.unit?.type === RoomType.ENTIRE_PLACE) {
      await blockAllRoomsForDates(tx, input.propertyId, input.roomId, checkIn, checkOut)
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
  const activeRooms = await tx.room.findMany({
    where: {
      propertyId,
      status: 'ACTIVE',
    },
    select: { id: true },
  })
  const rooms = activeRooms.filter((room) => room.id !== excludeRoomId)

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
      skipDuplicates: true,
    })
  }
}
