import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { getReservation } from '@/domains/booking/services/reservationService'
import { BookingStatus } from '@/generated/prisma/client'
import { resolveLocale, type Locale } from '@/i18n/config'
import PendingPolling from '@/domains/booking/components/PendingPolling'

// ─── Types ────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{ bookingId?: string; error?: string }>
}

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
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-gray-100 bg-white p-10 text-center shadow-xl">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-100">
          <span className="material-symbols-outlined text-3xl text-red-500">cancel</span>
        </div>
        <h1 className="mb-3 text-2xl font-bold font-display">{t('paymentCancelledTitle')}</h1>
        <p className="mb-8 text-gray-500">
          {t('paymentCancelledDesc')}
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-2xl bg-gray-900 px-6 py-3 font-semibold text-white transition hover:bg-gray-700"
        >
          <span className="material-symbols-outlined text-sm">arrow_back</span>
          {t('backHome')}
        </Link>
      </div>
    </div>
  )
}

async function NotFoundCard() {
  const t = await getTranslations('Guest.confirmation')
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-gray-100 bg-white p-10 text-center shadow-xl">
        <h1 className="mb-3 text-2xl font-bold font-display">{t('notFoundTitle')}</h1>
        <p className="mb-8 text-gray-500">{t('notFoundDesc')}</p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-2xl bg-gray-900 px-6 py-3 font-semibold text-white transition hover:bg-gray-700"
        >
          <span className="material-symbols-outlined text-sm">arrow_back</span>
          {t('backHome')}
        </Link>
      </div>
    </div>
  )
}

async function ConfirmedCard({
  booking,
}: {
  booking: Awaited<ReturnType<typeof getReservation>>
}) {
  if (!booking) return null
  const t = await getTranslations('Guest.confirmation')
  const locale = resolveLocale(await getLocale())
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-gray-100 bg-white p-10 shadow-xl">
        {/* Success header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <span
              className="material-symbols-outlined text-3xl text-green-600"
              style={{ fontVariationSettings: '"FILL" 1' }}
            >
              check_circle
            </span>
          </div>
          <h1 className="mb-2 text-2xl font-bold font-display">{t('confirmedTitle')}</h1>
          <p className="text-gray-500">{t('confirmedDesc')}</p>
        </div>

        {/* Confirmation code */}
        <div className="mb-6 rounded-xl bg-green-50 px-6 py-4 text-center border border-green-100">
          <p className="text-xs font-semibold uppercase tracking-widest text-green-700 mb-1">
            {t('confirmationCode')}
          </p>
          <p className="text-3xl font-bold tracking-widest text-green-800 font-display">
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
          <div className="flex justify-between border-t border-gray-100 pt-3 font-bold">
            <span>{t('totalPaid')}</span>
            <span>{formatCurrency(booking.totalPrice, locale)}</span>
          </div>
        </div>

        {/* CTA */}
        <a
          href="/dashboard"
          className="block w-full rounded-2xl bg-primary py-4 text-center text-lg font-bold text-white shadow-lg transition hover:bg-primary/80"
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
      <div className="flex items-center gap-2 text-gray-500">
        <span className="material-symbols-outlined text-base">{icon}</span>
        {label}
      </div>
      <span className="font-medium">{value}</span>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function ConfirmacaoPage({ searchParams }: PageProps) {
  const { bookingId, error } = await searchParams

  if (error) {
    return <CancelledCard />
  }

  if (!bookingId) {
    redirect('/')
  }

  const booking = await getReservation(bookingId)

  if (!booking) {
    return <NotFoundCard />
  }

  if (booking.status === BookingStatus.CONFIRMED) {
    return <ConfirmedCard booking={booking} />
  }

  // PENDING or any other status → show polling UI
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <PendingPolling bookingId={bookingId} />
    </div>
  )
}
