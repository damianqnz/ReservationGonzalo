export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { processInvoiceDeliveries } from '@/domains/invoicing/services/invoiceDeliveryService'
import { processInvoiceJobs } from '@/domains/invoicing/services/invoiceWorker'
import { logError } from '@/shared/lib/logger'

// ─── GET /api/cron/invoices ───────────────────────────────────────────────────
// Issues due invoices, then emails the issued ones. Protected by Authorization: Bearer <CRON_SECRET>.
// Answers counts only, the emails under `emails`. Each side is judged alone and the worse one wins:
// 207 when some were not issued or sent, 502 when none of those tried was.

// Time budget. Neither run starts a job that could outlive the shared deadline, taking each provider
// call at its timeout: issuing 4 x 15 s = 60 s, delivery 15 s + 30 s + 10 s = 55 s. So the deadline
// must exceed 60 s; 110 s lets jobs start during the first 50 s (issuing) and 55 s (delivery), and
// leaves 10 s of maxDuration (120 s) for database work and the answer. The caller must wait longer.
const BUDGET_MS = (maxDuration - 10) * 1000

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
    await settle('cron/invoices', () => processInvoiceJobs({ deadline })),
    await settle('cron/invoices emails', () => processInvoiceDeliveries({ deadline })),
  ]
  if (!issuing || !delivery) {
    return NextResponse.json({ data: null, error: 'Internal server error.' }, { status: 500 })
  }
  const status = Math.max(
    statusOf(issuing.issued, issuing.retrying + issuing.failed),
    statusOf(delivery.sent, delivery.retrying + delivery.failed),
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
