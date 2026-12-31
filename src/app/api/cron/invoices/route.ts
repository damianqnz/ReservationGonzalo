export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 180

import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'
import { nameIssuedSeries, processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { logError } from '@/shared/lib/logger'

// ─── GET /api/cron/invoices ───────────────────────────────────────────────────
// Issues due invoices, then emails the issued ones. Protected by Authorization: Bearer <CRON_SECRET>.
// Answers counts only, the emails under `emails`. Each side is judged alone and the worse one wins:
// 207 when some were not issued or sent, or were left for lack of time; 502 when none of those tried was.

// Time budget. Neither run starts a job that could outlive its deadline, taking each provider call at
// its timeout: issuing 4 x 15 s = 60 s, delivery 15 s + 30 s + 10 s = 55 s. The run has 170 s of the
// 180 s of maxDuration (10 s for database work and the answer). Issuing must end 55 s earlier, so it
// starts jobs during the first 55 s and at least one email always has time. The caller waits longer.
// Series names are looked up last, only with 15 s left, the whole lookup bounded by those 15 s.
const BUDGET_MS = (maxDuration - 10) * 1000
const DELIVERY_RESERVE_MS = 55_000

const statusOf = (done: number, notDone: number) => (!notDone ? 200 : done ? 207 : 502)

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

  const deadline = Date.now() + BUDGET_MS
  // One run failing must not stop the other
  const [issuing, delivery] = [
    await settle('cron/invoices', () => processInvoiceJobs({ deadline: deadline - DELIVERY_RESERVE_MS })),
    await settle('cron/invoices emails', () => processInvoiceDeliveries({ deadline })),
  ]
  // After both, so that it delays neither; not part of the answer
  await nameIssuedSeries({ deadline })
  if (!issuing || !delivery) {
    return NextResponse.json({ data: null, error: 'Internal server error.' }, { status: 500 })
  }
  const status = Math.max(
    statusOf(issuing.issued, issuing.retrying + issuing.failed),
    statusOf(delivery.sent, delivery.retrying + delivery.failed),
    issuing.deferred || delivery.deferred ? 207 : 200,
  )
  return NextResponse.json({ data: { ...issuing, emails: delivery }, error: null }, { status })
}

async function settle<T>(scope: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (error) {
    logError(scope, error)
    return null
  }
}
