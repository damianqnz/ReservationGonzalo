import { CouponType, BookingStatus } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import type { ValidateCouponResult } from '@/domains/pricing/types'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import {
  BelowMinimumAmountError,
  MIN_CHARGE_EUR,
  type CheckoutErrorCode,
} from '@/domains/payment/errors'

export type { ValidateCouponResult }

/** A validation outcome; a rejection may carry a stable `code` the client translates. */
export type CouponValidation =
  | ValidateCouponResult
  | { valid: false; error: string; code: CheckoutErrorCode }

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Calculates the discount amount based on coupon type and total price.
 * MULTIPLE_USE: discountValue < 100 → percentage; >= 100 → fixed EUR amount.
 */
function calculateDiscount(type: CouponType, discountValue: number, totalPrice: number): number {
  switch (type) {
    case CouponType.PERCENTAGE:
    case CouponType.FIRST_BOOKING:
      return Math.round(totalPrice * (discountValue / 100) * 100) / 100

    case CouponType.FIXED_AMOUNT:
      return Math.min(discountValue, totalPrice)

    case CouponType.MULTIPLE_USE:
      return discountValue < 100
        ? Math.round(totalPrice * (discountValue / 100) * 100) / 100
        : Math.min(discountValue, totalPrice)
  }
}

function buildDescription(type: CouponType, discountValue: number, custom?: string | null): string {
  if (custom) return custom
  if (type === CouponType.FIXED_AMOUNT) return `Desconto de €${discountValue.toFixed(0)}`
  if (type === CouponType.FIRST_BOOKING) return `${discountValue}% primeira reserva`
  if (type === CouponType.MULTIPLE_USE) {
    return discountValue < 100
      ? `Desconto de ${discountValue}%`
      : `Desconto de €${discountValue.toFixed(0)}`
  }
  return `Desconto de ${discountValue}%`
}

const FIRST_BOOKING_ONLY_MESSAGE = 'Este cupão é apenas para a primeira reserva.'

// ─── Service functions ────────────────────────────────────────────────────────

/**
 * Validates a coupon code for a given booking and guest email.
 * Checks: active, not expired, not exceeded maxUses, minNights, minOrderAmount,
 * and for FIRST_BOOKING type verifies the guest has no prior confirmed reservations.
 */
export async function validateCoupon(
  code: string,
  bookingId: string,
  guestEmail: string,
): Promise<CouponValidation> {
  const booking = await db.booking.findUnique({
    where: { id: bookingId },
    select: {
      totalPrice: true,
      nights: true,
      status: true,
      couponUsage: { select: { id: true } },
    },
  })

  if (!booking) return { valid: false, error: 'Reserva não encontrada.' }
  if (booking.status !== BookingStatus.PENDING)
    return { valid: false, error: 'Reserva não está pendente.' }
  if (booking.couponUsage)
    return { valid: false, error: 'Esta reserva já tem um cupão aplicado.' }

  const coupon = await db.coupon.findFirst({
    where: { code: { equals: code, mode: 'insensitive' } },
  })

  if (!coupon) return { valid: false, error: 'Código inválido ou expirado.' }
  if (!coupon.isActive) return { valid: false, error: 'Este cupão está inativo.' }
  if (coupon.expiresAt && coupon.expiresAt < new Date())
    return { valid: false, error: 'Este cupão expirou.' }
  if (coupon.maxUses !== null && coupon.currentUses >= coupon.maxUses)
    return { valid: false, error: 'Este cupão já atingiu o limite de utilizações.' }
  if (coupon.minNights !== null && booking.nights < coupon.minNights)
    return {
      valid: false,
      error: `Este cupão requer uma estadia mínima de ${coupon.minNights} noites.`,
    }
  if (coupon.minOrderAmount !== null && booking.totalPrice < coupon.minOrderAmount)
    return {
      valid: false,
      error: `Este cupão requer um valor mínimo de €${coupon.minOrderAmount.toFixed(0)}.`,
    }

  // FIRST_BOOKING: guest must have no prior confirmed/completed bookings
  // (pre-check only; applyCoupon re-checks it atomically under a per-email lock)
  if (coupon.type === CouponType.FIRST_BOOKING) {
    const prior = await db.booking.findFirst({
      where: {
        guestEmail: { equals: guestEmail, mode: 'insensitive' },
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
      },
      select: { id: true },
    })
    if (prior) return { valid: false, error: FIRST_BOOKING_ONLY_MESSAGE }
  }

  const discount = calculateDiscount(coupon.type, coupon.discountValue, booking.totalPrice)
  const finalPrice = getFinalPrice({ totalPrice: booking.totalPrice, discountAmount: discount })

  // Stripe cannot charge 0 < price < €0.50, and a free booking (exactly 0) is confirmed without Stripe.
  // Reject here, before applyCoupon records anything.
  if (finalPrice > 0 && finalPrice < MIN_CHARGE_EUR) {
    return { valid: false, error: new BelowMinimumAmountError().message, code: 'BELOW_MINIMUM' }
  }

  return {
    valid: true,
    couponId: coupon.id,
    discount,
    finalPrice,
    description: buildDescription(coupon.type, coupon.discountValue, coupon.description),
  }
}

/** A coupon redemption that conflicts with current state (maps to HTTP 409). */
export class CouponConflictError extends Error {
  readonly status = 409
  readonly code = 'COUPON_CONFLICT' satisfies CheckoutErrorCode
  constructor(message: string) {
    super(message)
    this.name = 'CouponConflictError'
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'
}

/**
 * Atomically applies a coupon to a booking in one transaction:
 * inserts the CouponUsage (unique per booking), claims one redemption with a
 * conditional update (`currentUses < maxUses`) and sets discountAmount on Booking.
 * FIRST_BOOKING coupons first take a per-email advisory lock and re-check eligibility,
 * so two simultaneous redemptions for the same guest cannot both succeed.
 *
 * @throws {CouponConflictError} 409 — booking already has a coupon, the coupon hit its
 *   limit, or (FIRST_BOOKING) the guest already holds or used a first-booking coupon.
 */
export async function applyCoupon(
  code: string,
  bookingId: string,
  guestEmail: string,
  discount: number,
) {
  const coupon = await db.coupon.findFirst({
    where: { code: { equals: code, mode: 'insensitive' } },
    select: { id: true, maxUses: true, type: true },
  })
  if (!coupon) throw new Error('Cupão não encontrado.')

  try {
    return await db.$transaction(async (tx) => {
      if (coupon.type === CouponType.FIRST_BOOKING) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coupon-first-booking:${guestEmail.toLowerCase()}`}))`

        const emailFilter = { equals: guestEmail, mode: 'insensitive' as const }
        const priorBooking = await tx.booking.findFirst({
          where: {
            guestEmail: emailFilter,
            status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
          },
          select: { id: true },
        })
        const priorRedemption = await tx.couponUsage.findFirst({
          where: {
            bookingId: { not: bookingId },
            guestEmail: emailFilter,
            coupon: { type: CouponType.FIRST_BOOKING },
            // Only a booking that still holds the coupon blocks: confirmed/completed, or
            // pending inside its payment hold. Expired holds and cancellations release it.
            booking: {
              OR: [
                { status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] } },
                { status: BookingStatus.PENDING, expiresAt: { gt: new Date() } },
              ],
            },
          },
          select: { id: true },
        })
        if (priorBooking || priorRedemption) {
          throw new CouponConflictError(FIRST_BOOKING_ONLY_MESSAGE)
        }
      }

      const usage = await tx.couponUsage.create({
        data: { couponId: coupon.id, bookingId, guestEmail, discount },
      })

      const claimed = await tx.coupon.updateMany({
        where: {
          id: coupon.id,
          ...(coupon.maxUses !== null && { currentUses: { lt: coupon.maxUses } }),
        },
        data: { currentUses: { increment: 1 } },
      })
      if (claimed.count === 0) {
        throw new CouponConflictError('Este cupão já atingiu o limite de utilizações.')
      }

      await tx.booking.update({
        where: { id: bookingId },
        data: { discountAmount: discount },
      })

      return usage
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw new CouponConflictError('Coupon already applied')
    throw error
  }
}

/**
 * Undoes `applyCoupon` for a booking in one transaction: removes the usage, releases the
 * claimed redemption and clears the booking's discount. A booking without usage is a no-op.
 * Used when the PaymentIntent could not be moved to the discounted price, so no coupon
 * stays recorded against a stale PaymentIntent.
 */
export async function revokeCouponUsage(bookingId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const usage = await tx.couponUsage.findUnique({
      where: { bookingId },
      select: { id: true, couponId: true },
    })
    if (!usage) return

    await tx.couponUsage.delete({ where: { id: usage.id } })
    await tx.coupon.updateMany({
      where: { id: usage.couponId, currentUses: { gt: 0 } },
      data: { currentUses: { decrement: 1 } },
    })
    await tx.booking.update({ where: { id: bookingId }, data: { discountAmount: 0 } })
  })
}

/**
 * Creates a new coupon. Throws if code already exists (case-insensitive).
 */
export async function createCoupon(data: {
  code: string
  type: CouponType
  discountValue: number
  description?: string
  maxUses?: number
  minNights?: number
  minOrderAmount?: number
  expiresAt?: Date
}) {
  const existing = await db.coupon.findFirst({
    where: { code: { equals: data.code, mode: 'insensitive' } },
    select: { id: true },
  })
  if (existing) throw new Error('Código de cupão já existe.')

  return db.coupon.create({
    data: {
      code: data.code.toUpperCase(),
      type: data.type,
      discountValue: data.discountValue,
      description: data.description,
      maxUses: data.maxUses ?? null,
      minNights: data.minNights ?? null,
      minOrderAmount: data.minOrderAmount ?? null,
      expiresAt: data.expiresAt ?? null,
    },
  })
}

/**
 * Returns all coupons with their usage count and total discount generated.
 */
export async function getCoupons() {
  return db.coupon.findMany({
    include: {
      usages: { select: { discount: true } },
      _count: { select: { usages: true } },
    },
    orderBy: { createdAt: 'desc' },
  })
}

/**
 * One page of coupons (same shape as `getCoupons` rows) plus stats over the
 * whole list, so the stat cards never depend on the page being shown.
 */
export async function getCouponsPage({ page, pageSize }: { page: number; pageSize: number }) {
  const [coupons, total, active, usage] = await Promise.all([
    db.coupon.findMany({
      include: {
        usages: { select: { discount: true } },
        _count: { select: { usages: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.coupon.count(),
    db.coupon.count({ where: { isActive: true } }),
    db.couponUsage.aggregate({ _sum: { discount: true } }),
  ])
  return {
    coupons,
    total,
    page,
    pageSize,
    stats: { total, active, totalDiscount: usage._sum.discount ?? 0 },
  }
}

/**
 * Sets the isActive flag of a coupon to an explicit value (idempotent).
 */
export async function setCouponActive(id: string, isActive: boolean) {
  const coupon = await db.coupon.findUnique({ where: { id }, select: { id: true } })
  if (!coupon) throw new Error('Cupão não encontrado.')
  return db.coupon.update({ where: { id }, data: { isActive } })
}

/**
 * Deletes a coupon. Throws if it has any usages.
 */
export async function deleteCoupon(id: string) {
  const count = await db.couponUsage.count({ where: { couponId: id } })
  if (count > 0) throw new Error('Não é possível eliminar um cupão com utilizações registadas.')
  return db.coupon.delete({ where: { id } })
}
