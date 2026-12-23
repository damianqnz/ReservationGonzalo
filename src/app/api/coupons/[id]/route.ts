import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRole } from '@/shared/lib/authz'
import { setCouponActive, deleteCoupon } from '@/domains/pricing/services/couponService'

const setActiveSchema = z.object({ isActive: z.boolean() })

// ─── PATCH /api/coupons/[id] — set active/inactive explicitly ────────────────

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  const { id } = await params

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }
  const parsed = setActiveSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ data: null, error: 'isActive must be a boolean.' }, { status: 400 })
  }

  try {
    const coupon = await setCouponActive(guard.user, id, parsed.data.isActive)
    return NextResponse.json({ data: { coupon }, error: null })
  } catch (error) {
    console.error('[coupons/[id]/PATCH]', error)
    if (error instanceof Error && error.message.includes('não encontrado')) {
      return NextResponse.json({ data: null, error: error.message }, { status: 404 })
    }
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}

// ─── DELETE /api/coupons/[id] — only if no usages ────────────────────────────

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  const { id } = await params

  try {
    await deleteCoupon(guard.user, id)
    return NextResponse.json({ data: { success: true }, error: null })
  } catch (error) {
    console.error('[coupons/[id]/DELETE]', error)
    if (error instanceof Error) {
      if (error.message.includes('utilizações')) {
        return NextResponse.json({ data: null, error: error.message }, { status: 409 })
      }
      if (error.message.includes('não encontrado')) {
        return NextResponse.json({ data: null, error: error.message }, { status: 404 })
      }
    }
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
