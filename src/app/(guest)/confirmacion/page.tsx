import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import {
  findGuestBookingByConfirmationProof,
  guestAccessCookieName,
} from '@/domains/booking/services/guestService'
import { bookerCookieName, guestAccessPath, isBooker } from '@/domains/booking/services/guestLink'
import { CopyButton } from '@/domains/booking/components/portal/CopyButton'
import { card, pressable, screen } from '@/domains/booking/components/portal/styles'
import { logError } from '@/shared/lib/logger'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import type { GuestBooking } from '@/domains/booking/types'
import { BookingStatus, PaymentStatus } from '@/generated/prisma/client'
import { resolveLocale, type Locale } from '@/i18n/config'
import PendingPolling from '@/domains/booking/components/PendingPolling'

// The URL holds the PaymentIntent client secret: it must never travel in a Referer
export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } }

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
    timeZone: 'UTC',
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

async function ConfirmedCard({ booking, href, action }: { booking: GuestBooking; href: string; action: 'viewDetails' | 'findBooking' }) {
  const t = await getTranslations('Guest.confirmation')
  const locale = resolveLocale(await getLocale())
  return (
    <main className={`${screen} flex flex-col justify-center`}>
      <div className="mx-auto w-full max-w-md space-y-4 px-4 py-6">
        <header>
          <CheckCircle2 size={40} className="mb-3 text-green-400" aria-hidden />
          <h1 className="font-display text-3xl leading-tight">{t('confirmedTitle')}</h1>
          <p className="mt-2 text-sm leading-relaxed text-text-muted">{t('confirmedDesc')}</p>
        </header>

        <div className={`${card} flex items-center justify-between gap-3`}>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-text-muted">{t('confirmationCode')}</p>
            <p className="select-all break-all text-2xl font-medium tracking-widest">{booking.confirmationCode}</p>
          </div>
          <CopyButton
            kind="reference"
            value={booking.confirmationCode}
            label={t('copyCode')}
            copiedLabel={t('copied')}
          />
        </div>

        <div className={`${card} space-y-3`}>
          {booking.property && <SummaryRow label={t('property')} value={booking.property.title} />}
          <SummaryRow label={t('checkIn')} value={formatDate(booking.checkIn, locale)} />
          <SummaryRow label={t('checkOut')} value={formatDate(booking.checkOut, locale)} />
          <SummaryRow label={t('nightsLabel')} value={t('nightsValue', { count: booking.nights })} />
          <div className="flex justify-between border-t border-line pt-3 font-medium">
            <span>{t('totalPaid')}</span>
            <span className="tabular-nums">{formatCurrency(getFinalPrice(booking), locale)}</span>
          </div>
        </div>

        {/* A plain anchor: the access route must be a full navigation, never a prefetch */}
        <a
          href={href}
          referrerPolicy="no-referrer"
          className={`flex h-14 items-center justify-center gap-2 rounded-2xl bg-primary font-medium text-background ${pressable}`}
        >
          {t(action)}
          <ArrowRight size={18} aria-hidden />
        </a>
      </div>
    </main>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="text-text-muted">{label}</span>
      <span className="text-right font-medium">{value}</span>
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
  // PaymentIntent (verified with Stripe), or the signed access cookie of a completed email + code
  // lookup. The precedence lives in guestService.
  let booking: Awaited<ReturnType<typeof findGuestBookingByConfirmationProof>> = null
  let paymentProven = false
  try {
    booking = await findGuestBookingByConfirmationProof(
      bookingId,
      {
        paymentIntent,
        clientSecret,
        code,
        accessToken: code ? (await cookies()).get(guestAccessCookieName(code))?.value : undefined,
      },
      () => {
        paymentProven = true
      },
    )
  } catch (error) {
    // e.g. no signing secret configured: fail closed to the generic card, no booking data
    logError('guest/confirmacion:proof', error)
  }

  if (!booking) {
    return <GenericConfirmationCard />
  }

  if (booking.status === BookingStatus.CONFIRMED || booking.status === BookingStatus.COMPLETED) {
    if (!paymentProven) {
      // A cookie holder already has access
      return <ConfirmedCard booking={booking} href={`/portal/${encodeURIComponent(booking.confirmationCode)}`} action="viewDetails" />
    }
    // The client secret alone can be fetched with the booking id: only the browser that booked gets the signed link
    const booker = isBooker(booking.id, (await cookies()).get(bookerCookieName(booking.id))?.value)
    return (
      <ConfirmedCard
        booking={booking}
        href={booker ? guestAccessPath(booking) : '/login?tab=guest'}
        action={booker ? 'viewDetails' : 'findBooking'}
      />
    )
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
