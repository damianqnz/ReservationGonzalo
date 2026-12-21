import { NextRequest, NextResponse } from 'next/server'
import { requireRole, resolvePropertyFilter } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { BookingStatus } from '@/generated/prisma/client'
import { listClientsQuerySchema } from '@/domains/analytics/validations/analyticsSchema'
import { computeClientStats } from '@/domains/analytics/lib/clientStats'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ClientRow {
  guestName: string
  guestEmail: string
  guestPhone: string | null
  guestCountry: string | null
  acceptedMarketing: boolean
  totalBookings: number
  totalSpent: number
  lastBooking: string   // YYYY-MM-DD
  firstBooking: string  // YYYY-MM-DD
  properties: string[]
  primarySource: string  // most frequent BookingSource
  sourceCount: number    // number of distinct sources
}


// ─── Helpers ──────────────────────────────────────────────────────────────────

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

// ─── GET /api/dashboard/clients ───────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response
  const { user } = guard

  const sp = Object.fromEntries(new URL(req.url).searchParams.entries())
  const parsed = listClientsQuerySchema.safeParse(sp)
  if (!parsed.success) {
    return NextResponse.json(
      { data: null, error: parsed.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { search, country, marketing, propertyId, period } = parsed.data

  try {
    // ── Resolve property scope (a requested propertyId can only narrow it) ──
    const propertyFilter = await resolvePropertyFilter(user, propertyId)
    if (!propertyFilter) {
      return NextResponse.json({ data: [], total: 0, stats: computeClientStats([]), error: null })
    }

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

    // ── Fetch raw bookings ──────────────────────────────────────────────────
    const bookings = await db.booking.findMany({
      where,
      select: {
        guestName:         true,
        guestEmail:        true,
        guestPhone:        true,
        guestCountry:      true,
        acceptedMarketing: true,
        totalPrice:        true,
        checkIn:           true,
        source:            true,
        property:          { select: { title: true } },
      },
      orderBy: { checkIn: 'desc' },
    })

    // ── Group by email ──────────────────────────────────────────────────────
    type AggRow = Omit<ClientRow, 'primarySource' | 'sourceCount'> & {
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
          totalSpent:        b.totalPrice,
          lastBooking:       checkInDate,
          firstBooking:      checkInDate,
          properties:        [b.property.title],
          _srcCounts:        { [src]: 1 },
        })
      } else {
        const existing = map.get(email)!
        // Keep most recent guestName / phone
        if (checkInDate >= existing.lastBooking) {
          existing.guestName   = b.guestName
          existing.guestPhone  = b.guestPhone ?? existing.guestPhone
          existing.lastBooking = checkInDate
        }
        if (checkInDate < existing.firstBooking) {
          existing.firstBooking = checkInDate
        }
        existing.totalBookings += 1
        existing.totalSpent    += b.totalPrice
        existing.acceptedMarketing = existing.acceptedMarketing || b.acceptedMarketing
        if (!existing.properties.includes(b.property.title)) {
          existing.properties.push(b.property.title)
        }
        existing._srcCounts[src] = (existing._srcCounts[src] ?? 0) + 1
      }
    }

    // ── Sort by lastBooking DESC, compute primarySource ─────────────────────
    const clients: ClientRow[] = Array.from(map.values())
      .sort((a, b) => b.lastBooking.localeCompare(a.lastBooking))
      .map(({ _srcCounts, ...rest }) => {
        let primarySource = 'WEBSITE'
        let maxCount = 0
        for (const [src, count] of Object.entries(_srcCounts)) {
          if (count > maxCount) { maxCount = count; primarySource = src }
        }
        return { ...rest, primarySource, sourceCount: Object.keys(_srcCounts).length }
      })

    // Stats cover the whole filtered set, so the UI never derives them from a page.
    return NextResponse.json({
      data: clients,
      total: clients.length,
      stats: computeClientStats(clients),
      error: null,
    })
  } catch (error) {
    console.error('[dashboard/clients/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
