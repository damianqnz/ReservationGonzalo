import { NextRequest, NextResponse } from 'next/server'
import { BookingStatus, NotificationType } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import {
  EMAIL_BOOKING_SELECT,
  sendCheckInReminderToGuest,
  sendCheckInReminderToOwner,
  sendCheckOutReminderToOwner,
  sendReviewInvitationToGuest,
} from '@/domains/notification/services/emailService'
import { notifyAllOwnerAdmins } from '@/domains/notification/services/notificationService'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { logError } from '@/shared/lib/logger'
import { cleanupExpiredRateLimits } from '@/shared/lib/rateLimiter'
import { releaseAbandonedHolds } from '@/domains/payment/services/paymentService'

export const maxDuration = 60
/** Counted from the start of the request: no hold is started later, leaving time for the last one. */
const SWEEP_DEADLINE_MS = 40_000
/** Below this, the sweep is left to /api/cron/holds. */
const SWEEP_MIN_MS = 10_000

// ─── GET /api/cron/reminders ──────────────────────────────────────────────────
//
// Intended to be called daily by a cron service (e.g. Vercel Cron, GitHub Actions).
// Protected by Authorization: Bearer <CRON_SECRET>.
//
// Jobs:
//   1. checkIn tomorrow + CONFIRMED → remind guest + owner
//   2. checkOut today   + CONFIRMED → remind owner
//   3. checkOut yesterday + COMPLETED → invite guest to leave a review
//   4. 1st of the month → monthly summary
//   5. purge expired rate-limit buckets (housekeeping; a failure is only logged)
//   6. free abandoned checkout holds: daily backup of /api/cron/holds (a failure is only logged)

export async function GET(req: NextRequest) {
  const startedAt = Date.now()
  // ── Auth ──────────────────────────────────────────────────────────────────
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    logError('cron/reminders', new Error('CRON_SECRET is not set'))
    return NextResponse.json({ data: null, error: 'Server misconfiguration.' }, { status: 500 })
  }

  const authHeader = req.headers.get('authorization') ?? ''
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ data: null, error: 'Unauthorized.' }, { status: 401 })
  }

  // ── Date ranges (UTC midnight boundaries) ─────────────────────────────────
  const now = new Date()

  const tomorrowStart = new Date(now)
  tomorrowStart.setDate(tomorrowStart.getDate() + 1)
  tomorrowStart.setHours(0, 0, 0, 0)
  const tomorrowEnd = new Date(tomorrowStart)
  tomorrowEnd.setHours(23, 59, 59, 999)

  const todayStart = new Date(now)
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date(now)
  todayEnd.setHours(23, 59, 59, 999)

  const yesterdayStart = new Date(now)
  yesterdayStart.setDate(yesterdayStart.getDate() - 1)
  yesterdayStart.setHours(0, 0, 0, 0)
  const yesterdayEnd = new Date(yesterdayStart)
  yesterdayEnd.setHours(23, 59, 59, 999)

  let processed = 0
  let errors = 0
  let failed = false

  try {
    // ── 1. Check-in reminders (checkIn = tomorrow, status CONFIRMED) ──────────
    const checkInTomorrow = await db.booking.findMany({
      where: {
        status: BookingStatus.CONFIRMED,
        checkIn: { gte: tomorrowStart, lte: tomorrowEnd },
      },
      select: EMAIL_BOOKING_SELECT,
    })

    for (const booking of checkInTomorrow) {
      const results = await Promise.allSettled([
        sendCheckInReminderToGuest(booking),
        sendCheckInReminderToOwner(booking),
      ])
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.success) {
          processed++
        } else {
          errors++
          logError(
            'cron/reminders checkIn',
            r.status === 'rejected' ? r.reason : new Error(r.value.error ?? 'reminder failed'),
            { bookingId: booking.id },
          )
        }
      }
    }

    // ── 2. Check-out reminders (checkOut = today, status CONFIRMED) ───────────
    const checkOutToday = await db.booking.findMany({
      where: {
        status: BookingStatus.CONFIRMED,
        checkOut: { gte: todayStart, lte: todayEnd },
      },
      select: EMAIL_BOOKING_SELECT,
    })

    for (const booking of checkOutToday) {
      const result = await sendCheckOutReminderToOwner(booking)
      if (result.success) {
        processed++
      } else {
        errors++
        logError('cron/reminders checkOut', new Error(result.error ?? 'reminder failed'), { bookingId: booking.id })
      }
    }

    // ── 3. Review invitations (checkOut = yesterday, status COMPLETED) ────────
    const checkOutYesterday = await db.booking.findMany({
      where: {
        status: BookingStatus.COMPLETED,
        checkOut: { gte: yesterdayStart, lte: yesterdayEnd },
      },
      select: EMAIL_BOOKING_SELECT,
    })

    for (const booking of checkOutYesterday) {
      const result = await sendReviewInvitationToGuest(booking)
      if (result.success) {
        processed++
      } else {
        errors++
        logError('cron/reminders review', new Error(result.error ?? 'invitation failed'), { bookingId: booking.id })
      }
    }

    // ── 4. Monthly summary (runs only on the 1st of each month) ──────────────
    if (now.getDate() === 1) {
      const lastMonthEnd   = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999)
      const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0)

      const [totalBookings, revenueAgg] = await db.$transaction([
        db.booking.count({
          where: {
            status:   { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
            checkIn:  { gte: lastMonthStart, lte: lastMonthEnd },
          },
        }),
        db.booking.aggregate({
          where: {
            status:   { in: [BookingStatus.CONFIRMED, BookingStatus.COMPLETED] },
            checkIn:  { gte: lastMonthStart, lte: lastMonthEnd },
          },
          _sum: { totalPrice: true, discountAmount: true },
        }),
      ])

      // Revenue is what guests paid: total − discounts (same rule as getFinalPrice)
      const totalRevenue = Math.max(
        0,
        Math.round((revenueAgg._sum.totalPrice ?? 0) * 100) -
          Math.round((revenueAgg._sum.discountAmount ?? 0) * 100),
      ) / 100
      const monthName    = lastMonthStart.toLocaleDateString('pt-PT', { month: 'long', year: 'numeric' })
      const avgValue     = totalBookings > 0 ? (totalRevenue / totalBookings).toFixed(0) : '0'

      const summaryTitle   = `📊 Resumo do mês de ${monthName}`
      const summaryMessage = `Tiveste ${totalBookings} reserva${totalBookings !== 1 ? 's' : ''} e €${totalRevenue.toFixed(0)} de receita em ${monthName}. Valor médio por reserva: €${avgValue}.`

      const summaryResults = await Promise.allSettled([
        notifyAllOwnerAdmins({
          type:    NotificationType.SYSTEM,
          title:   summaryTitle,
          message: summaryMessage,
          data:    { month: monthName, totalBookings, totalRevenue },
        }),
        // Broadcast: each OWNER/ADMIN's notificationPrefs (systemAlerts) decide whether they get it
        sendPushToOwner(
          { title: summaryTitle, body: summaryMessage, url: '/dashboard/analytics' },
          { type: NotificationType.SYSTEM },
        ),
      ])
      for (const r of summaryResults) {
        if (r.status === 'rejected') logError('cron/reminders summary', r.reason)
      }

      processed++
    }

    // ── 5. Housekeeping: expired rate-limit buckets ───────────────────────────
    try {
      await cleanupExpiredRateLimits()
    } catch (cleanupError) {
      logError('cron/reminders rateLimitCleanup', cleanupError)
    }

  } catch (err) {
    failed = true
    logError('cron/reminders', err)
  }

  // ── 6. Daily backup of the abandoned-hold sweep, whatever happened above ───
  try {
    const deadline = startedAt + SWEEP_DEADLINE_MS
    if (deadline - Date.now() < SWEEP_MIN_MS) {
      logError('cron/reminders holds', new Error('Hold sweep skipped: too little time left'), {
        elapsedMs: Date.now() - startedAt,
      })
    } else {
      await releaseAbandonedHolds(new Date(), deadline)
    }
  } catch (sweepError) {
    logError('cron/reminders holds', sweepError)
  }

  if (failed) {
    return NextResponse.json({ data: null, error: 'Internal server error.' }, { status: 500 })
  }
  return NextResponse.json({ data: { processed, errors }, error: null })
}
