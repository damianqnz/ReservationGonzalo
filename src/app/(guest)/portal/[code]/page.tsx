import Link from 'next/link'
import { ArrowLeft, Calendar, MapPin, Users, Download } from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import { findGuestBookingByCode } from '@/domains/booking/services/guestService'
import type { GuestBooking } from '@/domains/booking/types'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import { resolveLocale, type Locale } from '@/i18n/config'

const INTL_LOCALES: Record<Locale, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(date: Date, locale: Locale) {
  return new Date(date).toLocaleDateString(INTL_LOCALES[locale], {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function formatEUR(value: number, locale: Locale, currency = 'EUR') {
  return new Intl.NumberFormat(INTL_LOCALES[locale], {
    style: 'currency',
    currency,
  }).format(value)
}

// ── Status badge ─────────────────────────────────────────────────────────────

const STATUS_KEYS: Record<string, string> = {
  CONFIRMED: 'statusConfirmed',
  PENDING: 'statusPending',
  CANCELLED: 'statusCancelled',
  COMPLETED: 'statusCompleted',
  NO_SHOW: 'statusNoShow',
}

const STATUS_CLASSES: Record<string, string> = {
  CONFIRMED: 'bg-green-100 text-green-800',
  PENDING: 'bg-yellow-100 text-yellow-800',
  CANCELLED: 'bg-red-100 text-red-800',
  COMPLETED: 'bg-stone-100 text-stone-600',
  NO_SHOW: 'bg-stone-100 text-stone-600',
}

const PAYMENT_STATUS_KEYS: Record<string, string> = {
  UNPAID: 'paymentUnpaid',
  PARTIAL: 'paymentPartial',
  PAID: 'paymentPaid',
  REFUNDED: 'paymentRefunded',
}

const PAYMENT_STATUS_CLASSES: Record<string, string> = {
  UNPAID: 'bg-red-100 text-red-800',
  PARTIAL: 'bg-yellow-100 text-yellow-800',
  PAID: 'bg-green-100 text-green-800',
  REFUNDED: 'bg-blue-100 text-blue-800',
}

const POLICY_KEYS: Record<string, string> = {
  FLEXIBLE: 'policyFlexible',
  MODERATE: 'policyModerate',
  STRICT: 'policyStrict',
}

const ROOM_TYPE_KEYS: Record<string, string> = {
  SINGLE: 'roomSingle',
  DOUBLE: 'roomDouble',
  TWIN: 'roomTwin',
  SUITE: 'roomSuite',
  JUNIOR_SUITE: 'roomJuniorSuite',
  FAMILY: 'roomFamily',
  STUDIO: 'roomStudio',
  ENTIRE_PLACE: 'roomEntirePlace',
}

function Badge({
  label,
  className,
}: {
  label: string
  className: string
}) {
  return (
    <span
      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${className}`}
    >
      {label}
    </span>
  )
}

// ── Price row ─────────────────────────────────────────────────────────────────

function PriceRow({
  label,
  value,
  bold = false,
  negative = false,
}: {
  label: string
  value: string
  bold?: boolean
  negative?: boolean
}) {
  return (
    <div
      className={`flex justify-between items-center text-sm ${bold ? 'font-semibold text-stone-800' : 'text-stone-600'}`}
    >
      <span>{label}</span>
      <span className={negative ? 'text-green-700' : ''}>{value}</span>
    </div>
  )
}

// ── Not found ─────────────────────────────────────────────────────────────────

async function NotFound() {
  const t = await getTranslations('Guest.portalDetail')
  return (
    <div className="min-h-screen bg-stone-50 flex flex-col items-center justify-center px-4 text-center">
      <p className="text-4xl mb-4">🔍</p>
      <h1 className="font-display text-xl font-semibold text-stone-800 mb-2">
        {t('notFoundTitle')}
      </h1>
      <p className="text-sm text-stone-500 mb-6">
        {t('notFoundDesc')}
      </p>
      <Link
        href="/login"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#8b1a1a] hover:underline"
      >
        <ArrowLeft size={14} />
        {t('tryAgain')}
      </Link>
    </div>
  )
}

// ── Booking detail ─────────────────────────────────────────────────────────────

async function BookingDetail({ booking }: { booking: GuestBooking }) {
  const t = await getTranslations('Guest.portalDetail')
  const locale = resolveLocale(await getLocale())
  const coverImage = booking.property.images[0]
  const statusKey = STATUS_KEYS[booking.status]
  const statusLabel = statusKey ? t(statusKey) : booking.status
  const statusClass = STATUS_CLASSES[booking.status] ?? 'bg-stone-100 text-stone-600'
  const paymentKey = PAYMENT_STATUS_KEYS[booking.paymentStatus]
  const paymentLabel = paymentKey ? t(paymentKey) : booking.paymentStatus
  const paymentClass = PAYMENT_STATUS_CLASSES[booking.paymentStatus] ?? 'bg-stone-100 text-stone-600'
  const policyKey = POLICY_KEYS[booking.property.cancellationPolicy]
  const policyLabel = policyKey ? t(policyKey) : booking.property.cancellationPolicy
  const roomTypeKey = booking.room ? ROOM_TYPE_KEYS[booking.room.type] : undefined
  const roomTypeLabel = roomTypeKey ? t(roomTypeKey) : booking.room?.type
  const subtotal = booking.pricePerNight * booking.nights
  const mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(
    `${booking.property.address}, ${booking.property.city}`
  )}`

  return (
    <div className="min-h-screen bg-stone-50">
      <div className="max-w-2xl mx-auto px-4 py-10">
        {/* Back */}
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-stone-800 transition-colors mb-8"
        >
          <ArrowLeft size={16} />
          {t('back')}
        </Link>

        {/* Header */}
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-[#8b1a1a] mb-1">
              {booking.confirmationCode}
            </p>
            <h1 className="font-display text-2xl font-semibold text-stone-800">
              {booking.property.title}
            </h1>
            {booking.room && (
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-stone-500 text-sm">
                  {booking.room.name}
                </span>
                <span className="text-xs bg-stone-100 text-stone-600 px-2 py-0.5 rounded-full">
                  {roomTypeLabel}
                </span>
              </div>
            )}
          </div>
          <Badge label={statusLabel} className={statusClass} />
        </div>

        {/* Cover image */}
        {coverImage && (
          <div className="aspect-video w-full overflow-hidden rounded-xl mb-6">
            <img
              src={resolveImageUrl(coverImage, { width: 900 })}
              alt={coverImage.alt ?? booking.property.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Info cards */}
        <div className="space-y-4">
          {/* Dates */}
          <section className="bg-white rounded-xl border border-stone-200 p-5">
            <h2 className="font-display font-semibold text-stone-800 mb-4 flex items-center gap-2">
              <Calendar size={16} className="text-[#8b1a1a]" />
              {t('stayDates')}
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-1">
                  {t('checkIn')}
                </p>
                <p className="text-sm font-medium text-stone-800 capitalize">
                  {formatDate(booking.checkIn, locale)}
                </p>
                <p className="text-xs text-stone-500">
                  {t('checkInFrom', { time: booking.property.checkInTime })}
                </p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-1">
                  {t('checkOut')}
                </p>
                <p className="text-sm font-medium text-stone-800 capitalize">
                  {formatDate(booking.checkOut, locale)}
                </p>
                <p className="text-xs text-stone-500">
                  {t('checkOutUntil', { time: booking.property.checkOutTime })}
                </p>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-stone-100 flex items-center gap-4 text-sm text-stone-600">
              <span className="flex items-center gap-1.5">
                <Calendar size={13} className="text-stone-400" />
                {t('nights', { count: booking.nights })}
              </span>
              <span className="flex items-center gap-1.5">
                <Users size={13} className="text-stone-400" />
                {t('guests', { count: booking.guestCount })}
              </span>
            </div>
          </section>

          {/* Price breakdown */}
          <section className="bg-white rounded-xl border border-stone-200 p-5">
            <h2 className="font-display font-semibold text-stone-800 mb-4">
              {t('priceSummary')}
            </h2>
            <div className="space-y-2.5">
              <PriceRow
                label={t('priceNightLine', {
                  price: formatEUR(booking.pricePerNight, locale),
                  count: booking.nights,
                })}
                value={formatEUR(subtotal, locale)}
              />
              {booking.cleaningFee > 0 && (
                <PriceRow
                  label={t('cleaning')}
                  value={formatEUR(booking.cleaningFee, locale)}
                />
              )}
              {booking.securityDeposit > 0 && (
                <PriceRow
                  label={t('securityDeposit')}
                  value={formatEUR(booking.securityDeposit, locale)}
                />
              )}
              {booking.discountAmount && booking.discountAmount > 0 && (
                <PriceRow
                  label={t('discount')}
                  value={`-${formatEUR(booking.discountAmount, locale)}`}
                  negative
                />
              )}
              <div className="pt-2 border-t border-stone-200">
                <PriceRow
                  label={t('totalPaid')}
                  value={`${formatEUR(booking.totalPrice, locale)} ${booking.currency}`}
                  bold
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-stone-500">
                  {t('paymentStatus')}
                </span>
                <Badge
                  label={paymentLabel}
                  className={paymentClass}
                />
              </div>
            </div>
          </section>

          {/* Cancellation policy */}
          <section className="bg-white rounded-xl border border-stone-200 p-5">
            <h2 className="font-display font-semibold text-stone-800 mb-2">
              {t('cancellationPolicy')}
            </h2>
            <p className="text-sm text-stone-600">
              {policyLabel}
            </p>
          </section>

          {/* Como chegar */}
          <section className="bg-white rounded-xl border border-stone-200 p-5">
            <h2 className="font-display font-semibold text-stone-800 mb-3 flex items-center gap-2">
              <MapPin size={16} className="text-[#8b1a1a]" />
              {t('directions')}
            </h2>
            <p className="text-sm text-stone-600 mb-3">
              {booking.property.address}
              <br />
              {booking.property.city}, {booking.property.country}
            </p>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#8b1a1a] hover:underline"
            >
              <MapPin size={14} />
              {t('openMaps')}
            </a>
          </section>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <a
              href={`/api/guest/bookings/${booking.id}/pdf?code=${encodeURIComponent(booking.confirmationCode)}`}
              className="flex-1 flex items-center justify-center gap-2 bg-[#8b1a1a] hover:bg-[#6d1414] text-white font-semibold py-3 rounded-lg transition-colors text-sm"
            >
              <Download size={15} />
              {t('downloadPdf')}
            </a>
            <Link
              href="/login"
              className="flex-1 flex items-center justify-center gap-2 border border-stone-200 text-stone-700 font-semibold py-3 rounded-lg hover:bg-stone-50 transition-colors text-sm"
            >
              <ArrowLeft size={15} />
              {t('back')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Page export ──────────────────────────────────────────────────────────────

export default async function PortalCodePage({
  params,
}: {
  params: Promise<{ code: string }>
}) {
  const { code } = await params
  const booking = await findGuestBookingByCode(decodeURIComponent(code))

  if (!booking) return <NotFound />
  return <BookingDetail booking={booking} />
}
