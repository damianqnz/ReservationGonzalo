import { PricingRuleType } from '@/generated/prisma/client'
import type { CheckoutErrorCode } from '@/domains/payment/errors'

// ─── pricingService types ─────────────────────────────────────────────────────

export interface SeasonalPriceInput {
  startDate: Date
  endDate: Date
  pricePerNight: number
  /** Applies to stays arriving within the season */
  minNights?: number | null
}

export interface PricingRuleInput {
  type: PricingRuleType
  value: number
  isPercentage: boolean
}

export interface PriceBreakdown {
  nights: number
  /** Sum of nightly base prices (seasonal or default), without weekend markup */
  baseSubtotal: number
  weekendNights: number
  /** Total extra amount added for weekend nights */
  weekendMarkup: number
  /** baseSubtotal + weekendMarkup */
  subtotal: number
  longStayDiscount: number
  /** subtotal - longStayDiscount (accommodation cost only — does NOT include cleaningFee / securityDeposit) */
  totalPrice: number
  /** Average effective nightly price = totalPrice / nights */
  pricePerNight: number
}

/** What a guest pays for a stay: the figures the booking stores. */
export interface StayQuote {
  nights: number
  /** Average accommodation price per night, without fees */
  pricePerNight: number
  cleaningFee: number
  securityDeposit: number
  total: number
  currency: string
}

// ─── couponService types ──────────────────────────────────────────────────────

/** A rejection may carry a stable `code` the client translates instead of the message. */
export type ValidateCouponResult =
  | { valid: true; couponId: string; discount: number; finalPrice: number; description: string }
  | { valid: false; error: string; code?: CheckoutErrorCode }

/** The signed-in user a coupon operation runs for: coupons are scoped by creator, ADMIN sees all. */
export interface CouponActor {
  id: string
  role: string
}
