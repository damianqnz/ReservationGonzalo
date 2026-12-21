import { getFinalPrice } from '@/domains/pricing/services/finalPrice'

/**
 * Revenue of a set of bookings from their aggregated sums: what guests actually
 * paid (total − discount, S4), never below zero.
 */
export function netRevenue(sum: { totalPrice: number | null; discountAmount: number | null }): number {
  return getFinalPrice({ totalPrice: sum.totalPrice ?? 0, discountAmount: sum.discountAmount })
}
