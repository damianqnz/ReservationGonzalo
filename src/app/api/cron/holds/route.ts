export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { releaseAbandonedHolds } from '@/domains/payment/services/paymentService'
import { logError } from '@/shared/lib/logger'

// ─── GET /api/cron/holds ──────────────────────────────────────────────────────
// Frees abandoned checkout holds. Protected by Authorization: Bearer <CRON_SECRET>.
// Answers counts only; 207 when some holds could not be processed.

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    logError('cron/holds', new Error('CRON_SECRET is not set'))
    return NextResponse.json({ data: null, error: 'Server misconfiguration.' }, { status: 500 })
  }

  const authHeader = req.headers.get('authorization') ?? ''
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const counts = await releaseAbandonedHolds()
    return NextResponse.json({ data: counts, error: null }, { status: counts.failed > 0 ? 207 : 200 })
  } catch (error) {
    logError('cron/holds', error)
    return NextResponse.json({ data: null, error: 'Internal server error.' }, { status: 500 })
  }
}
