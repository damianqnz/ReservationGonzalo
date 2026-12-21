import { NextRequest, NextResponse } from 'next/server'
import { isAdmin, requireRole } from '@/shared/lib/authz'
import { computeAnalytics } from '@/domains/analytics/services/analyticsService'
import { analyticsQuerySchema } from '@/domains/analytics/validations/analyticsSchema'

export async function GET(req: NextRequest) {
  try {
    const guard = await requireRole('OWNER')
    if (!guard.ok) return guard.response
    const { user } = guard

    const parsed = analyticsQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
    if (!parsed.success) {
      return NextResponse.json({ data: null, error: 'Parâmetros inválidos' }, { status: 400 })
    }

    const { year, propertyId } = parsed.data
    const currentYear = new Date().getFullYear()

    const data = await computeAnalytics(
      isAdmin(user) ? null : user.id,
      year ?? currentYear,
      propertyId,
    )

    return NextResponse.json({ data, error: null })
  } catch (error) {
    console.error('[analytics]', error)
    return NextResponse.json({ data: null, error: 'Erro interno do servidor' }, { status: 500 })
  }
}
