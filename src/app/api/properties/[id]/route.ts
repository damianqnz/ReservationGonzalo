import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/shared/lib/authz'
import {
  getPropertyById,
  updateProperty,
  deleteProperty,
} from '@/domains/property/services/propertyService'
import {
  updatePropertySchema,
} from '@/domains/property/validations/propertySchema'
import { invalid } from '@/shared/lib/apiResponse'
import { sendAccessIfDue } from '@/domains/notification/services/guestMessageService'

/** Fields that can make access details due, or complete, for bookings already waiting. */
const ACCESS_FIELDS = [
  'accessCode',
  'wifiName',
  'wifiPassword',
  'floor',
  'accessInstructions',
  'contactPhone',
  'accessAutoSend',
  'accessSendHoursBefore',
  'checkInTime',
] as const
const ACCESS_SEND_BUDGET_MS = 20_000

// ─── GET /api/properties/[id] — public ───────────────────────────────────────

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const result = await getPropertyById(id)
  if (result.error) {
    return NextResponse.json({ data: null, error: result.error }, { status: result.status })
  }
  return NextResponse.json({ data: result.data, error: null })
}

// ─── PATCH /api/properties/[id] — owner auth, verify ownerId ─────────────────

export async function PATCH(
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

  const parsed = updatePropertySchema.safeParse(body)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  const result = await updateProperty(id, parsed.data, user.id, user.role)
  if (result.error) {
    return NextResponse.json({ data: null, error: result.error }, { status: result.status })
  }
  if (ACCESS_FIELDS.some((field) => parsed.data[field] !== undefined)) {
    await sendAccessIfDue({ propertyId: id, deadline: Date.now() + ACCESS_SEND_BUDGET_MS })
  }
  return NextResponse.json({ data: result.data, error: null })
}

// ─── DELETE /api/properties/[id] — owner or admin, hard delete ───────────────

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const { id } = await params

  const result = await deleteProperty(id, user.id, user.role)
  if (result.error) {
    return NextResponse.json({ data: null, error: result.error }, { status: result.status })
  }
  return NextResponse.json({ data: result.data, error: null })
}
