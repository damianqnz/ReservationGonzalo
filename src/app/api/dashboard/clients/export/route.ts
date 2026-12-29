import { NextRequest, NextResponse } from 'next/server'
import { requireRole, resolvePropertyFilter } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { BookingStatus } from '@/generated/prisma/client'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import { format } from 'date-fns'
import { CSV_BOM, csvRow } from '@/app/api/dashboard/_lib/csv'
import { exportClientsQuerySchema } from '@/domains/analytics/validations/analyticsSchema'
import { invalid } from '@/shared/lib/apiResponse'

// ─── Country names (PT locale) ────────────────────────────────────────────────

const COUNTRY_NAMES: Record<string, string> = {
  PT: 'Portugal',       ES: 'Espanha',        FR: 'França',
  DE: 'Alemanha',       GB: 'Reino Unido',    IT: 'Itália',
  BR: 'Brasil',         NL: 'Países Baixos',  BE: 'Bélgica',
  US: 'Estados Unidos', CH: 'Suíça',          AT: 'Áustria',
  PL: 'Polónia',        SE: 'Suécia',         NO: 'Noruega',
  DK: 'Dinamarca',      FI: 'Finlândia',      IE: 'Irlanda',
  CA: 'Canadá',         AU: 'Austrália',
}

function countryName(code: string | null): string {
  if (!code) return ''
  return COUNTRY_NAMES[code.toUpperCase()] ?? code
}


function periodStart(period: string): Date | null {
  const now = new Date()
  if (period === '30d') return new Date(now.getTime() - 30 * 86_400_000)
  if (period === '90d') return new Date(now.getTime() - 90 * 86_400_000)
  if (period === '1y')  return new Date(now.getTime() - 365 * 86_400_000)
  return null
}

function toYMD(date: Date): string {
  return date.toISOString().split('T')[0]
}

// ─── CSV ──────────────────────────────────────────────────────────────────────

const CSV_HEADERS = ['Nome', 'Email', 'Telefone', 'País', 'Canal', 'Reservas',
                     'Total Gasto (EUR)', 'Primeira Reserva', 'Última Reserva', 'Aceitou Marketing']

function csvResponse(dataRows: string[]): NextResponse {
  const csv = CSV_BOM + [CSV_HEADERS.join(','), ...dataRows].join('\r\n') + '\r\n'
  const filename = `clientes-${format(new Date(), 'yyyy-MM-dd')}.csv`
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  })
}

// ─── GET /api/dashboard/clients/export ────────────────────────────────────────

export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const sp = Object.fromEntries(new URL(req.url).searchParams.entries())
  const parsed = exportClientsQuerySchema.safeParse(sp)
  if (!parsed.success) {
    return invalid(parsed.error)
  }

  const { search, country, marketing, propertyId, period } = parsed.data

  try {
    // ── Resolve property scope (a requested propertyId can only narrow it) ──
    const propertyFilter = await resolvePropertyFilter(user, propertyId)
    if (!propertyFilter) return csvResponse([])

    // ── Build WHERE clause ──────────────────────────────────────────────────
    const cutoff = periodStart(period)

    const where = {
      status: { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
      ...propertyFilter,
      ...(country     ? { guestCountry: country } : {}),
      ...(marketing !== undefined
        ? { acceptedMarketing: marketing === 'true' }
        : {}),
      ...(cutoff      ? { checkIn: { gte: cutoff } } : {}),
      ...(search
        ? {
            OR: [
              { guestName:  { contains: search, mode: 'insensitive' as const } },
              { guestEmail: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    }

    const bookings = await db.booking.findMany({
      where,
      select: {
        guestName:         true,
        guestEmail:        true,
        guestPhone:        true,
        guestCountry:      true,
        acceptedMarketing: true,
        totalPrice:        true,
        discountAmount:    true,
        checkIn:           true,
        source:            true,
        property:          { select: { title: true } },
      },
      orderBy: { checkIn: 'desc' },
    })

    // ── Group by email ──────────────────────────────────────────────────────
    type AggRow = {
      guestName: string; guestEmail: string; guestPhone: string | null
      guestCountry: string | null; acceptedMarketing: boolean
      totalBookings: number; totalSpent: number
      lastBooking: string; firstBooking: string
      _srcCounts: Record<string, number>
    }

    const map = new Map<string, AggRow>()

    for (const b of bookings) {
      const email = b.guestEmail.toLowerCase()
      const checkInDate = toYMD(b.checkIn)
      const src = b.source as string

      if (!map.has(email)) {
        map.set(email, {
          guestName:         b.guestName,
          guestEmail:        b.guestEmail,
          guestPhone:        b.guestPhone,
          guestCountry:      b.guestCountry,
          acceptedMarketing: b.acceptedMarketing,
          totalBookings:     1,
          totalSpent:        getFinalPrice(b),
          lastBooking:       checkInDate,
          firstBooking:      checkInDate,
          _srcCounts:        { [src]: 1 },
        })
      } else {
        const existing = map.get(email)!
        if (checkInDate >= existing.lastBooking) {
          existing.guestName  = b.guestName
          existing.guestPhone = b.guestPhone ?? existing.guestPhone
          existing.lastBooking = checkInDate
        }
        if (checkInDate < existing.firstBooking) {
          existing.firstBooking = checkInDate
        }
        existing.totalBookings += 1
        existing.totalSpent    += getFinalPrice(b)
        existing.acceptedMarketing = existing.acceptedMarketing || b.acceptedMarketing
        existing._srcCounts[src] = (existing._srcCounts[src] ?? 0) + 1
      }
    }

    const SOURCE_LABELS: Record<string, string> = {
      WEBSITE: 'Website', AIRBNB: 'Airbnb', BOOKING: 'Booking', MANUAL: 'Manual',
    }

    const clients = Array.from(map.values())
      .sort((a, b) => b.lastBooking.localeCompare(a.lastBooking))
      .map(({ _srcCounts, ...rest }) => {
        let primarySource = 'WEBSITE'
        let maxCount = 0
        for (const [src, count] of Object.entries(_srcCounts)) {
          if (count > maxCount) { maxCount = count; primarySource = src }
        }
        return { ...rest, primarySource }
      })

    return csvResponse(
      clients.map((c) =>
        csvRow([
          c.guestName,
          c.guestEmail,
          c.guestPhone ?? '',
          countryName(c.guestCountry),
          SOURCE_LABELS[c.primarySource] ?? c.primarySource,
          c.totalBookings,
          c.totalSpent.toFixed(2),
          c.firstBooking,
          c.lastBooking,
          c.acceptedMarketing ? 'Sim' : 'Não',
        ]),
      ),
    )
  } catch (error) {
    console.error('[dashboard/clients/export/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
