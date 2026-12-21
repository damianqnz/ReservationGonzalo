import { NextResponse } from 'next/server'
import { isAdmin, requireRole } from '@/shared/lib/authz'
import { db } from '@/shared/lib/db'
import { BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { netRevenue } from '@/domains/analytics/lib/revenue'

const DAY_MS = 86_400_000

// ─── GET /api/dashboard/stats ─────────────────────────────────────────────────

export async function GET() {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  // ADMIN sees every property; an owner only their own
  const ownerFilter = isAdmin(guard.user) ? {} : { ownerId: guard.user.id }

  try {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)
    const daysInMonth = monthEnd.getDate()
    const weekFromNow = new Date(now.getTime() + 7 * DAY_MS)

    const [totalBookings, pendingBookings, confirmedBookings, revenueAgg, properties] =
      await db.$transaction([
        db.booking.count({ where: { property: ownerFilter } }),
        db.booking.count({ where: { property: ownerFilter, status: BookingStatus.PENDING } }),
        db.booking.count({ where: { property: ownerFilter, status: BookingStatus.CONFIRMED } }),
        db.booking.aggregate({
          where: { property: ownerFilter, paymentStatus: PaymentStatus.PAID },
          _sum: { totalPrice: true, discountAmount: true },
        }),
        db.property.findMany({ where: ownerFilter, select: { id: true } }),
      ])

    const occupancyBookings = await db.booking.findMany({
      where: {
        property: ownerFilter,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        checkIn: { lt: monthEnd },
        checkOut: { gt: monthStart },
      },
      select: { checkIn: true, checkOut: true },
    })

    let occupiedDays = 0
    for (const b of occupancyBookings) {
      const start = b.checkIn > monthStart ? b.checkIn : monthStart
      const end = b.checkOut < monthEnd ? b.checkOut : monthEnd
      occupiedDays += Math.max(0, Math.ceil((end.getTime() - start.getTime()) / DAY_MS))
    }
    const totalCapacityDays = daysInMonth * Math.max(1, properties.length)
    const occupancyRate = Math.min(100, Math.round((occupiedDays / totalCapacityDays) * 100))

    const upcomingCheckIns = await db.booking.count({
      where: {
        property: ownerFilter,
        status: BookingStatus.CONFIRMED,
        checkIn: { gte: now, lte: weekFromNow },
      },
    })

    return NextResponse.json({
      data: {
        totalBookings,
        pendingBookings,
        confirmedBookings,
        totalRevenue: netRevenue(revenueAgg._sum),
        occupancyRate,
        upcomingCheckIns,
        propertyCount: properties.length,
      },
      error: null,
    })
  } catch (error) {
    console.error('[dashboard/stats/GET]', error)
    return NextResponse.json({ data: null, error: 'An unexpected error occurred.' }, { status: 500 })
  }
}
