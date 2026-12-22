import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import {
  pushSubscribeSchema,
  pushUnsubscribeSchema,
} from '@/domains/notification/validations/notificationSchema'
import { invalid } from '@/shared/lib/apiResponse'

// ─── POST /api/push/subscribe ─────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const guard = await requireSession()
  if (!guard.ok) return guard.response
  const { user } = guard

  const body = await req.json()
  const result = pushSubscribeSchema.safeParse(body)
  if (!result.success) {
    return invalid(result.error)
  }

  const { endpoint, keys } = result.data.subscription

  try {
    await db.pushSubscription.upsert({
      where:  { endpoint },
      update: { p256dh: keys.p256dh, auth: keys.auth },
      create: {
        userId:   user.id,
        endpoint,
        p256dh:   keys.p256dh,
        auth:     keys.auth,
      },
    })

    return NextResponse.json({ data: { subscribed: true }, error: null }, { status: 200 })
  } catch (error) {
    console.error('[push/subscribe/POST]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}

// ─── DELETE /api/push/subscribe ───────────────────────────────────────────────

export async function DELETE(req: NextRequest) {
  const guard = await requireSession()
  if (!guard.ok) return guard.response
  const { user } = guard

  const body = await req.json()
  const result = pushUnsubscribeSchema.safeParse(body)
  if (!result.success) {
    return invalid(result.error)
  }

  try {
    await db.pushSubscription.deleteMany({
      where: { endpoint: result.data.endpoint, userId: user.id },
    })

    return NextResponse.json({ data: { unsubscribed: true }, error: null }, { status: 200 })
  } catch (error) {
    console.error('[push/subscribe/DELETE]', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
