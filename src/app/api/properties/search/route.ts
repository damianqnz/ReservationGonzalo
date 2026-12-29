import { NextRequest, NextResponse } from 'next/server'
import { searchProperties } from '@/domains/property/services/propertyService'
import { searchPropertySchema } from '@/domains/property/validations/propertySchema'
import { invalid } from '@/shared/lib/apiResponse'

/**
 * GET /api/properties/search — public
 * Returns ACTIVE properties available for the given dates and guest count.
 *
 * Query params:
 *   checkIn  — calendar day, YYYY-MM-DD (optional)
 *   checkOut — calendar day, YYYY-MM-DD (optional, at most MAX_STAY_NIGHTS later)
 *   guests   — integer total (optional; legacy clients, read as all adults)
 *   adults   — integer >= 1 (optional, paired with children)
 *   children — integer >= 0, children up to 12 (optional)
 */
export async function GET(req: NextRequest) {
  const params = Object.fromEntries(req.nextUrl.searchParams)

  const parsed = searchPropertySchema.safeParse(params)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  const { checkIn, checkOut, guests, adults, children } = parsed.data

  if ((checkIn && !checkOut) || (!checkIn && checkOut)) {
    return NextResponse.json(
      { data: null, error: 'Both checkIn and checkOut are required together.' },
      { status: 400 },
    )
  }

  if (checkIn && checkOut && checkOut <= checkIn) {
    return NextResponse.json(
      { data: null, error: 'checkOut must be after checkIn.' },
      { status: 400 },
    )
  }

  // adults/children win; a legacy `guests` param is read as that many adults.
  const totalGuests = adults !== undefined ? adults + (children ?? 0) : guests
  const result = await searchProperties({
    checkIn,
    checkOut,
    guests: totalGuests,
    children: children ?? 0,
  })
  if (result.error) {
    return NextResponse.json({ data: null, error: result.error }, { status: result.status })
  }
  return NextResponse.json({ data: result.data, error: null })
}
