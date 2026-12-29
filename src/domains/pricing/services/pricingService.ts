import { db } from '@/shared/lib/db'
import { PricingRuleType } from '@/generated/prisma/client'
import type { SeasonalPriceInput, PricingRuleInput, PriceBreakdown, StayQuote } from '@/domains/pricing/types'
import { MAX_STAY_NIGHTS } from '@/domains/pricing/validations/pricingSchema'

export type { PriceBreakdown, StayQuote }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function normalizeUTC(d: Date): Date {
  const n = new Date(d)
  n.setUTCHours(0, 0, 0, 0)
  return n
}

function findSeasonal(
  date: Date,
  seasonalPrices: SeasonalPriceInput[]
): SeasonalPriceInput | undefined {
  return seasonalPrices.find((s) => {
    const start = normalizeUTC(s.startDate)
    const end = normalizeUTC(s.endDate)
    return date >= start && date <= end
  })
}

function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100
}

/** A date range that cannot be priced; the message is safe to show. */
export class PricingRangeError extends Error {
  readonly status = 400
  constructor(message: string) {
    super(message)
    this.name = 'PricingRangeError'
  }
}

/** The stay is shorter than the minimum of the season it arrives in. */
export class SeasonMinNightsError extends PricingRangeError {
  constructor(readonly minNights: number) {
    super(`Minimum stay for these dates is ${minNights} nights`)
    this.name = 'SeasonMinNightsError'
  }
}

/** Where old data overlaps, the season created last wins (`findSeasonal` takes the first match). */
const SEASON_QUERY = {
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  select: { startDate: true, endDate: true, pricePerNight: true, minNights: true },
}

// ─── calculateNightlyPrice ────────────────────────────────────────────────────

/**
 * Calculates the price for a single night.
 * Priority: seasonal price → weekend markup → minimum price.
 * Does NOT apply long-stay discount (that is totals-level, not per-night).
 */
export function calculateNightlyPrice(
  basePrice: number,
  date: Date,
  seasonalPrices: SeasonalPriceInput[],
  pricingRules: PricingRuleInput[]
): number {
  const normalized = normalizeUTC(date)

  // 1. Seasonal override
  const seasonal = findSeasonal(normalized, seasonalPrices)
  const nightBase = seasonal ? seasonal.pricePerNight : basePrice

  let nightPrice = nightBase

  // 2. Weekend markup (Friday = 5, Saturday = 6 in UTC)
  const dow = normalized.getUTCDay()
  const isWeekend = dow === 5 || dow === 6
  if (isWeekend) {
    const rule = pricingRules.find((r) => r.type === PricingRuleType.WEEKEND_MARKUP)
    if (rule) {
      const markup = rule.isPercentage ? nightBase * (rule.value / 100) : rule.value
      nightPrice += markup
    }
  }

  // 3. Floor: minimum price
  const minRule = pricingRules.find((r) => r.type === PricingRuleType.MINIMUM_PRICE)
  if (minRule) {
    nightPrice = Math.max(nightPrice, minRule.value)
  }

  return nightPrice
}

// ─── calculateTotalPrice ──────────────────────────────────────────────────────

/**
 * Fetches pricing data from the DB and calculates the full price breakdown
 * for a stay. Returns accommodation cost only — cleaning fee and security
 * deposit must be added by the caller (reservationService).
 */
export async function calculateTotalPrice(
  propertyId: string,
  roomId: string | null,
  checkIn: Date,
  checkOut: Date
): Promise<PriceBreakdown> {
  const ci = normalizeUTC(checkIn)
  const co = normalizeUTC(checkOut)
  const nights = Math.round((co.getTime() - ci.getTime()) / (1000 * 60 * 60 * 24))

  if (!(nights > 0)) throw new PricingRangeError('Check-out must be after check-in')
  if (nights > MAX_STAY_NIGHTS) {
    throw new PricingRangeError(`Stay cannot be longer than ${MAX_STAY_NIGHTS} nights`)
  }

  // ── Fetch pricing data ────────────────────────────────────────────────────
  const property = await db.property.findUniqueOrThrow({
    where: { id: propertyId },
    select: {
      pricePerNight: true,
      seasonalPrices: { where: { roomId: null }, ...SEASON_QUERY },
      pricingRules: {
        where: { roomId: null },
        select: { type: true, value: true, isPercentage: true },
      },
    },
  })

  let basePrice = property.pricePerNight
  let seasonalPrices: SeasonalPriceInput[] = property.seasonalPrices
  let pricingRules: PricingRuleInput[] = property.pricingRules

  if (roomId) {
    const room = await db.room.findUniqueOrThrow({
      where: { id: roomId, propertyId },
      select: {
        pricePerNight: true,
        seasonalPrices: { where: { propertyId }, ...SEASON_QUERY },
        pricingRules: {
          where: { propertyId },
          select: { type: true, value: true, isPercentage: true },
        },
      },
    })

    basePrice = room.pricePerNight

    // Room rules take precedence over property rules of the same type
    const roomRuleTypes = new Set(room.pricingRules.map((r) => r.type))
    pricingRules = [
      ...room.pricingRules,
      ...property.pricingRules.filter((r) => !roomRuleTypes.has(r.type)),
    ]

    // Room seasonal prices + property seasonal prices (room wins when both match a date)
    seasonalPrices = [...room.seasonalPrices, ...property.seasonalPrices]
  }

  const arrivalMinNights = findSeasonal(ci, seasonalPrices)?.minNights
  if (arrivalMinNights && nights < arrivalMinNights) throw new SeasonMinNightsError(arrivalMinNights)

  // ── Per-night calculation ─────────────────────────────────────────────────
  const weekendRule = pricingRules.find((r) => r.type === PricingRuleType.WEEKEND_MARKUP)
  const minRule = pricingRules.find((r) => r.type === PricingRuleType.MINIMUM_PRICE)

  let baseSubtotal = 0
  let weekendMarkup = 0
  let weekendNights = 0

  const cursor = new Date(ci)

  for (let i = 0; i < nights; i++) {
    const seasonal = findSeasonal(cursor, seasonalPrices)
    const nightBase = seasonal ? seasonal.pricePerNight : basePrice

    const dow = cursor.getUTCDay()
    const isWeekend = dow === 5 || dow === 6

    let markup = 0
    if (isWeekend) {
      weekendNights++
      if (weekendRule) {
        markup = weekendRule.isPercentage
          ? nightBase * (weekendRule.value / 100)
          : weekendRule.value
      }
    }

    const nightPrice = Math.max(nightBase + markup, minRule?.value ?? 0)

    weekendMarkup += markup
    // What the floor adds counts as base price, so base + markup stays the subtotal
    baseSubtotal += nightPrice - markup
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }

  baseSubtotal = roundCents(baseSubtotal)
  weekendMarkup = roundCents(weekendMarkup)
  const subtotal = roundCents(baseSubtotal + weekendMarkup)

  // ── Long-stay discount ────────────────────────────────────────────────────
  let longStayDiscount = 0
  const longStayRule = pricingRules.find((r) => r.type === PricingRuleType.LONG_STAY_DISCOUNT)

  if (nights >= 7 && longStayRule) {
    longStayDiscount = longStayRule.isPercentage
      ? subtotal * (longStayRule.value / 100)
      : longStayRule.value
    longStayDiscount = roundCents(Math.min(longStayDiscount, subtotal))
  }

  const totalPrice = subtotal - longStayDiscount

  // Apply minimum price floor to total after discount
  if (minRule) {
    const minTotal = minRule.value * nights
    if (totalPrice < minTotal) {
      longStayDiscount = roundCents(Math.max(0, subtotal - minTotal))
    }
  }

  const finalTotal = roundCents(subtotal - longStayDiscount)

  return {
    nights,
    baseSubtotal,
    weekendNights,
    weekendMarkup,
    subtotal,
    longStayDiscount,
    totalPrice: finalTotal,
    pricePerNight: finalTotal / nights,
  }
}

// ─── quoteStay ────────────────────────────────────────────────────────────────

/** The full amount createReservation charges for a stay: accommodation + cleaning + deposit. */
export async function quoteStay(
  propertyId: string,
  roomId: string | null,
  checkIn: Date,
  checkOut: Date
): Promise<StayQuote> {
  const [pricing, fees] = await Promise.all([
    calculateTotalPrice(propertyId, roomId, checkIn, checkOut),
    db.property.findUniqueOrThrow({
      where: { id: propertyId },
      select: { cleaningFee: true, securityDeposit: true, currency: true },
    }),
  ])

  return {
    nights: pricing.nights,
    pricePerNight: pricing.pricePerNight,
    cleaningFee: fees.cleaningFee,
    securityDeposit: fees.securityDeposit,
    total: pricing.totalPrice + fees.cleaningFee + fees.securityDeposit,
    currency: fees.currency,
  }
}
