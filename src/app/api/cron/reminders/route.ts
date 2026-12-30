import { NextRequest, NextResponse } from 'next/server'
import { BookingStatus, NotificationType } from '@/generated/prisma/client'
import { db } from '@/shared/lib/db'
import {
  EMAIL_BOOKING_SELECT,
  sendCheckInReminderToOwner,
  sendCheckOutReminderToOwner,
} from '@/domains/notification/services/emailService'
import {
  sendDueAccessDetails,
  sendGuestReminder,
  sendReviewInvitation,
} from '@/domains/notification/services/guestMessageService'
import { stayDay } from '@/domains/booking/lib/accessRelease'
import { notifyAllOwnerAdmins } from '@/domains/notification/services/notificationService'
import { sendPushToOwner } from '@/shared/lib/webPush'
import { logError } from '@/shared/lib/logger'
import { cleanupExpiredRateLimits } from '@/shared/lib/rateLimiter'
import { releaseAbandonedHolds } from '@/domains/payment/services/paymentService'

export const maxDuration = 60
/** Counted from the start of the request: no hold is started later, leaving time for the last one. */
const SWEEP_DEADLINE_MS = 40_000
/** The access emails go first and may not take the whole run. */
const ACCESS_DEADLINE_MS = 25_000
/** Past the next daily run, plus its scheduling drift. */
const ACCESS_LOOKAHEAD_MS = 25 * 60 * 60 * 1000
/** Below this, the sweep is left to /api/cron/holds. */
const SWEEP_MIN_MS = 10_000

// ─── GET /api/cron/reminders ──────────────────────────────────────────────────
//
// Intended to be called daily by a cron service (e.g. Vercel Cron, GitHub Actions).
// Protected by Authorization: Bearer <CRON_SECRET>.
//
// Days are Lisbon calendar days. Jobs:
//   0. access details due, or due before the next run could reach the guest: backup of /api/cron/access
//   1. checkIn tomorrow + CONFIRMED → remind guest (unless the access email covers it) + owner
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

  const now = new Date()
  const day = (offset: number) => ({ gte: stayDay(now, offset), lt: stayDay(now, offset + 1) })

  let processed = 0
  let errors = 0
  let failed = false

  try {
    const access = await sendDueAccessDetails({
      lookaheadMs: ACCESS_LOOKAHEAD_MS,
      deadline: startedAt + ACCESS_DEADLINE_MS,
    })
    processed += access.sent
    errors += access.failed
  } catch (accessError) {
    logError('cron/reminders access', accessError)
  }

  try {
    // ── 1. Check-in reminders (checkIn = tomorrow, status CONFIRMED) ──────────
    const checkInTomorrow = await db.booking.findMany({
      where: {
        status: BookingStatus.CONFIRMED,
        checkIn: day(1),
      },
      select: EMAIL_BOOKING_SELECT,
    })

    for (const booking of checkInTomorrow) {
      const results = await Promise.allSettled([
        sendGuestReminder(booking.id),
        sendCheckInReminderToOwner(booking),
      ])
      const [guest, owner] = results
      if (guest.status === 'fulfilled' && guest.value === 'sent') processed++
      if (guest.status === 'rejected' || guest.value === 'failed') {
        errors++
        logError(
          'cron/reminders checkIn',
          guest.status === 'rejected' ? guest.reason : new Error('guest reminder failed'),
          { bookingId: booking.id },
        )
      }
      if (owner.status === 'fulfilled' && owner.value.success) {
        processed++
      } else {
        errors++
        logError(
          'cron/reminders checkIn',
          owner.status === 'rejected' ? owner.reason : new Error(owner.value.error ?? 'reminder failed'),
          { bookingId: booking.id },
        )
      }
    }

    // ── 2. Check-out reminders (checkOut = today, status CONFIRMED) ───────────
    const checkOutToday = await db.booking.findMany({
      where: {
        status: BookingStatus.CONFIRMED,
        checkOut: day(0),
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
        checkOut: day(-1),
      },
      select: EMAIL_BOOKING_SELECT,
    })

    for (const booking of checkOutYesterday) {
      const outcome = await sendReviewInvitation(booking.id)
      if (outcome === 'sent') processed++
      if (outcome === 'failed') {
        errors++
        logError('cron/reminders review', new Error('invitation failed'), { bookingId: booking.id })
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
