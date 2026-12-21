import { NextRequest, NextResponse } from 'next/server'
import { isAdmin, requireRole } from '@/shared/lib/authz'
import { computeAnalytics } from '@/domains/analytics/services/analyticsService'
import { analyticsToCsv } from '@/domains/analytics/lib/analyticsCsv'
import { analyticsQuerySchema } from '@/domains/analytics/validations/analyticsSchema'

// ─── GET /api/dashboard/analytics/export — CSV of the current analytics view ──

export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const parsed = analyticsQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success) {
    return NextResponse.json({ data: null, error: 'Parâmetros inválidos' }, { status: 400 })
  }

  const year = parsed.data.year ?? new Date().getFullYear()

  try {
    const data = await computeAnalytics(
      isAdmin(user) ? null : user.id,
      year,
      parsed.data.propertyId,
    )

    return new NextResponse(analyticsToCsv(data, year), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="analytics-${year}.csv"`,
      },
    })
  } catch (error) {
    console.error('[analytics/export]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
