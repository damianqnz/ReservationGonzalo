export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { logError } from '@/shared/lib/logger'

// ─── GET /api/cron/invoices ───────────────────────────────────────────────────
// Issues due invoices. Protected by Authorization: Bearer <CRON_SECRET>.
// Answers counts only; 207 when some were not issued, 502 when none of those tried was.

function isAuthorized(header: string, secret: string): boolean {
  const given = Buffer.from(header)
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    logError('cron/invoices', new Error('CRON_SECRET is not set'))
    return NextResponse.json({ data: null, error: 'Server misconfiguration.' }, { status: 500 })
  }

  if (!isAuthorized(req.headers.get('authorization') ?? '', cronSecret)) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const counts = await processInvoiceJobs()
    const notIssued = counts.retrying + counts.failed
    const status = !notIssued ? 200 : counts.issued ? 207 : 502
    return NextResponse.json({ data: counts, error: null }, { status })
  } catch (error) {
    logError('cron/invoices', error)
    return NextResponse.json({ data: null, error: 'Internal server error.' }, { status: 500 })
  }
}
