import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import { getCouponsPage, createCoupon } from '@/domains/pricing/services/couponService'
import { parsePagination } from '@/app/api/dashboard/_lib/pagination'
import { createCouponSchema } from '@/domains/pricing/validations/couponSchema'
import { invalid } from '@/shared/lib/apiResponse'

// ─── GET /api/coupons — owner (own coupons) / admin (all) ───────────────────────────────────────────

export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  const { searchParams } = req.nextUrl
  const { page, pageSize } = parsePagination(
    { page: searchParams.get('page'), pageSize: searchParams.get('pageSize') },
    { defaultSize: 20, maxSize: 100 },
  )

  try {
    const data = await getCouponsPage(guard.user, { page, pageSize })
    return NextResponse.json({ data, error: null })
  } catch (error) {
    console.error('[coupons/GET]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}

// ─── POST /api/coupons — owner only ──────────────────────────────────────────

export async function POST(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const result = createCouponSchema.safeParse(body)
  if (!result.success) {
    return invalid(result.error)
  }

  try {
    const coupon = await createCoupon(guard.user, result.data)
    return NextResponse.json({ data: { coupon }, error: null }, { status: 201 })
  } catch (error) {
    console.error('[coupons/POST]', error)
    if (error instanceof Error && error.message.includes('já existe')) {
      return NextResponse.json({ data: null, error: error.message }, { status: 409 })
    }
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
