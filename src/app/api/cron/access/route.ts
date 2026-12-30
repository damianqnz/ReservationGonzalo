export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextRequest, NextResponse } from 'next/server'
import {
  sendDueAccessDetails,
  sendDueConfirmations,
} from '@/domains/notification/services/guestMessageService'
import { logError } from '@/shared/lib/logger'

/** No send is started that could run past this, counted from the request start. */
const DEADLINE_MS = 45_000

// ─── GET /api/cron/access ─────────────────────────────────────────────────────
// Sends the access details that are due, then retries undelivered booking confirmations. Protected by Authorization: Bearer <CRON_SECRET>.
// Answers counts only; 207 when some failed or a property lacks the data, 502 when every send failed.

export async function GET(req: NextRequest) {
  const deadline = Date.now() + DEADLINE_MS
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    logError('cron/access', new Error('CRON_SECRET is not set'))
    return NextResponse.json({ data: null, error: 'Server misconfiguration.' }, { status: 500 })
  }

  const authHeader = req.headers.get('authorization') ?? ''
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const access = await sendDueAccessDetails({ deadline })
    const confirmations = await sendDueConfirmations({ deadline })
    const counts = {
      ...access,
      sent: access.sent + confirmations.sent,
      failed: access.failed + confirmations.failed,
    }
    const status = counts.failed && !counts.sent ? 502 : counts.failed || counts.missing ? 207 : 200
    return NextResponse.json({ data: counts, error: null }, { status })
  } catch (error) {
    logError('cron/access', error)
    return NextResponse.json({ data: null, error: 'Internal server error.' }, { status: 500 })
  }
}
