import { NextRequest, NextResponse } from 'next/server'
import { syncAllCalendars } from '@/domains/calendar/services/icalService'

/**
 * GET /api/ical/sync
 * Cron endpoint — called every 30 minutes by .github/workflows/ical-sync.yml, with
 * the daily Vercel Cron (vercel.json) as backup.
 * Protected by CRON_SECRET header.
 * 502 when every feed failed, 207 when some failed or were partly unreadable.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }

  try {
    const result = await syncAllCalendars()
    console.error(
      `[ical/sync] Synced ${result.succeeded}/${result.total} calendars. Failed: ${result.failed}`,
    )

    // A partly unreadable feed was still imported
    if (result.total > 0 && result.failed - result.partial === result.total) {
      return NextResponse.json({ data: result, error: 'Every calendar feed failed.' }, { status: 502 })
    }
    return NextResponse.json({ data: result, error: null }, { status: result.failed > 0 ? 207 : 200 })
  } catch (error) {
    console.error('[ical/sync/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
