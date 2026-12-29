import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import {
  findGuestBookingByConfirmationProof,
  guestAccessCookieName,
} from '@/domains/booking/services/guestService'
import { logError } from '@/shared/lib/logger'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import type { GuestBooking } from '@/domains/booking/types'
import { BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { resolveLocale, type Locale } from '@/i18n/config'
import PendingPolling from '@/domains/booking/components/PendingPolling'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{
    bookingId?: string
    code?: string
    error?: string
    payment_intent?: string
    payment_intent_client_secret?: string
  }>
}

/** How long past the payment hold the page still waits for the confirmation. */
const CONFIRMATION_WAIT_MS = 2 * 60 * 1000
const isPast = (time: number) => time < Date.now()

// ─── Helpers ─────────────────────────────────────────────────────────────────

const INTL_LOCALES: Record<Locale, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
}

function formatDate(date: Date | string, locale: Locale): string {
  return new Date(date).toLocaleDateString(INTL_LOCALES[locale], {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  })
}

function formatCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALES[locale], { style: 'currency', currency: 'EUR' }).format(amount)
}

// ─── UI sub-components ────────────────────────────────────────────────────────

async function CancelledCard() {
  const t = await getTranslations('Guest.confirmation')
  return (
    <div className="flex min-h-screen items-center justify-center bg-white/5 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-10 text-center shadow-xl">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/15">
          <span className="material-symbols-outlined text-3xl text-red-400">cancel</span>
        </div>
        <h1 className="mb-3 text-2xl font-bold font-display">{t('paymentCancelledTitle')}</h1>
        <p className="mb-8 text-text-muted">
          {t('paymentCancelledDesc')}
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-semibold text-background transition hover:opacity-90"
        >
          <span className="material-symbols-outlined text-sm">arrow_back</span>
          {t('backHome')}
        </Link>
      </div>
    </div>
  )
}

function NoticeCard({ title, body, action }: { title: string; body: string; action: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-10 text-center shadow-xl">
        <h1 className="mb-3 text-2xl font-display">{title}</h1>
        <p className="mb-8 text-text-muted">{body}</p>
        <Link href="/" className="block w-full rounded-2xl bg-primary px-6 py-3 font-medium text-background transition hover:opacity-90">
          {action}
        </Link>
      </div>
    </div>
  )
}

/** The booking was cancelled: never poll forever, and say what happens to any money taken. */
async function InactiveBookingCard() {
  const t = await getTranslations('Guest.confirmation')
  return <NoticeCard title={t('inactiveTitle')} body={t('inactiveDesc')} action={t('bookAgain')} />
}

async function RefundedCard() {
  const t = await getTranslations('Guest.confirmation')
  return <NoticeCard title={t('inactiveTitle')} body={t('refundedDesc')} action={t('bookAgain')} />
}

/** The hold ran out with no confirmed payment: stop waiting and say what happens next. */
async function UnconfirmedCard() {
  const t = await getTranslations('Guest.confirmation')
  return <NoticeCard title={t('unconfirmedTitle')} body={t('unconfirmedDesc')} action={t('bookAgain')} />
}

/** Shown when the redirect carries no proof of payment: no booking data at all. */
async function GenericConfirmationCard() {
  const t = await getTranslations('Guest.confirmation')
  return (
    <div className="flex min-h-screen items-center justify-center bg-white/5 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-surface p-10 text-center shadow-xl">
        <h1 className="mb-3 text-2xl font-bold font-display">{t('genericTitle')}</h1>
        <p className="mb-8 text-text-muted">{t('genericDesc')}</p>
        <Link
          href="/login?tab=guest"
          className="mb-3 block w-full rounded-2xl bg-primary px-6 py-3 font-semibold text-background transition hover:opacity-90"
        >
          {t('findBooking')}
        </Link>
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-text-muted hover:text-text-main"
        >
          <span className="material-symbols-outlined text-sm">arrow_back</span>
          {t('backHome')}
        </Link>
      </div>
    </div>
  )
}

async function ConfirmedCard({ booking }: { booking: GuestBooking }) {
  const t = await getTranslations('Guest.confirmation')
  const locale = resolveLocale(await getLocale())
  return (
    <div className="flex min-h-screen items-center justify-center bg-white/5 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-surface p-10 shadow-xl">
        {/* Success header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-500/15">
            <span
              className="material-symbols-outlined text-3xl text-green-400"
              style={{ fontVariationSettings: '"FILL" 1' }}
            >
              check_circle
            </span>
          </div>
          <h1 className="mb-2 text-2xl font-bold font-display">{t('confirmedTitle')}</h1>
          <p className="text-text-muted">{t('confirmedDesc')}</p>
        </div>

        {/* Confirmation code */}
        <div className="mb-6 rounded-xl bg-green-500/10 px-6 py-4 text-center border border-green-500/30">
          <p className="text-xs font-semibold uppercase tracking-widest text-green-400 mb-1">
            {t('confirmationCode')}
          </p>
          <p className="text-3xl font-bold tracking-widest text-green-300 font-display">
            {booking.confirmationCode}
          </p>
        </div>

        {/* Booking summary */}
        <div className="space-y-3 mb-8">
          {booking.property && (
            <SummaryRow
              icon="home"
              label={t('property')}
              value={booking.property.title}
            />
          )}
          <SummaryRow
            icon="calendar_today"
            label={t('checkIn')}
            value={formatDate(booking.checkIn, locale)}
          />
          <SummaryRow
            icon="calendar_today"
            label={t('checkOut')}
            value={formatDate(booking.checkOut, locale)}
          />
          <SummaryRow
            icon="nights_stay"
            label={t('nightsLabel')}
            value={t('nightsValue', { count: booking.nights })}
          />
          <div className="flex justify-between border-t border-white/10 pt-3 font-bold">
            <span>{t('totalPaid')}</span>
            <span>{formatCurrency(getFinalPrice(booking), locale)}</span>
          </div>
        </div>

        {/* CTA */}
        <a
          href="/dashboard"
          className="block w-full rounded-2xl bg-primary py-4 text-center text-lg font-bold text-background shadow-lg transition hover:bg-primary/80"
        >
          {t('viewDetails')}
        </a>
      </div>
    </div>
  )
}

function SummaryRow({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <div className="flex items-center gap-2 text-text-muted">
        <span className="material-symbols-outlined text-base">{icon}</span>
        {label}
      </div>
      <span className="font-medium">{value}</span>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function ConfirmacaoPage({ searchParams }: PageProps) {
  const {
    bookingId,
    code,
    error,
    payment_intent: paymentIntent,
    payment_intent_client_secret: clientSecret,
  } = await searchParams

  if (error) {
    return <CancelledCard />
  }

  if (!bookingId) {
    redirect('/')
  }

  // Guest details are only shown to whoever holds the client secret of this booking's Stripe
  // PaymentIntent (verified with Stripe), or (nothing was paid: 100% coupon) the signed access
  // cookie issued by /api/checkout. The precedence lives in guestService.
  let booking: Awaited<ReturnType<typeof findGuestBookingByConfirmationProof>> = null
  try {
    booking = await findGuestBookingByConfirmationProof(bookingId, {
      paymentIntent,
      clientSecret,
      code,
      accessToken: code ? (await cookies()).get(guestAccessCookieName(code))?.value : undefined,
    })
  } catch (error) {
    // e.g. no signing secret configured: fail closed to the generic card, no booking data
    logError('guest/confirmacion:proof', error)
  }

  if (!booking) {
    return <GenericConfirmationCard />
  }

  if (booking.status === BookingStatus.CONFIRMED || booking.status === BookingStatus.COMPLETED) {
    return <ConfirmedCard booking={booking} />
  }

  if (booking.paymentStatus === PaymentStatus.REFUNDED) {
    return <RefundedCard />
  }

  if (booking.status !== BookingStatus.PENDING) {
    return <InactiveBookingCard />
  }

  if (booking.expiresAt && isPast(booking.expiresAt.getTime() + CONFIRMATION_WAIT_MS)) {
    return <UnconfirmedCard />
  }

  // PENDING → show polling UI
  return (
    <div className="flex min-h-screen items-center justify-center bg-white/5 p-4">
      <PendingPolling bookingId={bookingId} />
    </div>
  )
}
