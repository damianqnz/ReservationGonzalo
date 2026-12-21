import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import {
  listPropertyPricing,
  createPricingEntry,
} from '@/domains/property/services/propertyService'
import {
  createPricingEntrySchema,
} from '@/domains/pricing/validations/pricingSchema'

// ─── GET /api/properties/[id]/pricing ────────────────────────────────────────

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const { id } = await params
  const result = await listPropertyPricing(id, user.id, user.role)
  if (result.error) {
    return NextResponse.json({ data: null, error: result.error }, { status: result.status })
  }
  return NextResponse.json({ data: result.data, error: null })
}

// ─── POST /api/properties/[id]/pricing ───────────────────────────────────────

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const { id } = await params

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ data: null, error: 'Invalid JSON body.' }, { status: 400 })
  }

  const parsed = createPricingEntrySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { data: null, error: parsed.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const result = await createPricingEntry(id, parsed.data, user.id, user.role)
  if (result.error) {
    return NextResponse.json({ data: null, error: result.error }, { status: result.status })
  }
  return NextResponse.json({ data: result.data, error: null }, { status: 201 })
}
