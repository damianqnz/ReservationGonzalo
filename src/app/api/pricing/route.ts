import { NextRequest, NextResponse } from 'next/server'
import { calculateTotalPrice, PricingRangeError } from '@/domains/pricing/services/pricingService'
import { calculatePriceQuerySchema } from '@/domains/pricing/validations/pricingSchema'
import { fail, invalid } from '@/shared/lib/apiResponse'

/**
 * GET /api/pricing — calculate price breakdown for given dates.
 * Used by checkout page and property page for price preview.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)

  const result = calculatePriceQuerySchema.safeParse(Object.fromEntries(searchParams))
  if (!result.success) {
    return invalid(result.error)
  }

  const { propertyId, roomId, checkIn, checkOut } = result.data

  try {
    const breakdown = await calculateTotalPrice(
      propertyId,
      roomId ?? null,
      new Date(checkIn),
      new Date(checkOut),
    )

    return NextResponse.json({ data: breakdown, error: null })
  } catch (error) {
    console.error('[pricing/GET]', error)
    if (error instanceof PricingRangeError) return fail(error.message, 400)
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      return fail('Property not found.', 404)
    }
    return fail('An unexpected error occurred.', 500)
  }
}
