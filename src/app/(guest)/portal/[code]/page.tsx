import Link from 'next/link'
import { cookies } from 'next/headers'
import { ArrowLeft, Calendar, MapPin, Users, Download } from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import {
  findGuestBookingWithAccess,
  guestAccessCookieName,
} from '@/domains/booking/services/guestService'
import type { GuestBooking } from '@/domains/booking/types'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import { logError } from '@/shared/lib/logger'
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
  CONFIRMED: 'bg-green-500/15 text-green-300',
  PENDING: 'bg-yellow-500/15 text-yellow-300',
  CANCELLED: 'bg-red-500/15 text-red-300',
  COMPLETED: 'bg-white/5 text-text-main',
  NO_SHOW: 'bg-white/5 text-text-main',
}

const PAYMENT_STATUS_KEYS: Record<string, string> = {
  UNPAID: 'paymentUnpaid',
  PARTIAL: 'paymentPartial',
  PAID: 'paymentPaid',
  REFUNDED: 'paymentRefunded',
}

const PAYMENT_STATUS_CLASSES: Record<string, string> = {
  UNPAID: 'bg-red-500/15 text-red-300',
  PARTIAL: 'bg-yellow-500/15 text-yellow-300',
  PAID: 'bg-green-500/15 text-green-300',
  REFUNDED: 'bg-blue-500/15 text-blue-300',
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
      className={`flex justify-between items-center text-sm ${bold ? 'font-semibold text-text-main' : 'text-text-main'}`}
    >
      <span>{label}</span>
      <span className={negative ? 'text-green-400' : ''}>{value}</span>
    </div>
  )
}

// ── Not found ─────────────────────────────────────────────────────────────────

async function NotFound() {
  const t = await getTranslations('Guest.portalDetail')
  return (
    <div className="min-h-screen bg-white/5 flex flex-col items-center justify-center px-4 text-center">
      <p className="text-4xl mb-4">🔍</p>
      <h1 className="font-display text-xl font-semibold text-text-main mb-2">
        {t('notFoundTitle')}
      </h1>
      <p className="text-sm text-text-muted mb-6">
        {t('notFoundDesc')}
      </p>
      <Link
        href="/login?tab=guest"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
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
  const statusClass = STATUS_CLASSES[booking.status] ?? 'bg-white/5 text-text-main'
  const paymentKey = PAYMENT_STATUS_KEYS[booking.paymentStatus]
  const paymentLabel = paymentKey ? t(paymentKey) : booking.paymentStatus
  const paymentClass = PAYMENT_STATUS_CLASSES[booking.paymentStatus] ?? 'bg-white/5 text-text-main'
  const policyKey = POLICY_KEYS[booking.property.cancellationPolicy]
  const policyLabel = policyKey ? t(policyKey) : booking.property.cancellationPolicy
  const roomTypeKey = booking.room ? ROOM_TYPE_KEYS[booking.room.type] : undefined
  const roomTypeLabel = roomTypeKey ? t(roomTypeKey) : booking.room?.type
  const subtotal = booking.pricePerNight * booking.nights
  const mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(
    `${booking.property.address}, ${booking.property.city}`
  )}`

  return (
    <div className="min-h-screen bg-white/5">
      <div className="max-w-2xl mx-auto px-4 py-10">
        {/* Back */}
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-sm text-text-muted hover:text-text-main transition-colors mb-8"
        >
          <ArrowLeft size={16} />
          {t('back')}
        </Link>

        {/* Header */}
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-primary mb-1">
              {booking.confirmationCode}
            </p>
            <h1 className="font-display text-2xl font-semibold text-text-main">
              {booking.property.title}
            </h1>
            {booking.room && (
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-text-muted text-sm">
                  {booking.room.name}
                </span>
                <span className="text-xs bg-white/5 text-text-main px-2 py-0.5 rounded-full">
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
          <section className="bg-surface rounded-xl border border-white/10 p-5">
            <h2 className="font-display font-semibold text-text-main mb-4 flex items-center gap-2">
              <Calendar size={16} className="text-primary" />
              {t('stayDates')}
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                  {t('checkIn')}
                </p>
                <p className="text-sm font-medium text-text-main capitalize">
                  {formatDate(booking.checkIn, locale)}
                </p>
                <p className="text-xs text-text-muted">
                  {t('checkInFrom', { time: booking.property.checkInTime })}
                </p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-text-muted mb-1">
                  {t('checkOut')}
                </p>
                <p className="text-sm font-medium text-text-main capitalize">
                  {formatDate(booking.checkOut, locale)}
                </p>
                <p className="text-xs text-text-muted">
                  {t('checkOutUntil', { time: booking.property.checkOutTime })}
                </p>
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-white/10 flex items-center gap-4 text-sm text-text-main">
              <span className="flex items-center gap-1.5">
                <Calendar size={13} className="text-text-muted" />
                {t('nights', { count: booking.nights })}
              </span>
              <span className="flex items-center gap-1.5">
                <Users size={13} className="text-text-muted" />
                {t('guests', { count: booking.guestCount })}
              </span>
            </div>
          </section>

          {/* Price breakdown */}
          <section className="bg-surface rounded-xl border border-white/10 p-5">
            <h2 className="font-display font-semibold text-text-main mb-4">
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
              {(booking.discountAmount ?? 0) > 0 && (
                <PriceRow
                  label={t('discount')}
                  value={`-${formatEUR(booking.discountAmount ?? 0, locale)}`}
                  negative
                />
              )}
              <div className="pt-2 border-t border-white/10">
                <PriceRow
                  label={t(booking.paymentStatus === 'PAID' ? 'totalPaid' : 'total')}
                  value={`${formatEUR(getFinalPrice(booking), locale)} ${booking.currency}`}
                  bold
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-text-muted">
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
          <section className="bg-surface rounded-xl border border-white/10 p-5">
            <h2 className="font-display font-semibold text-text-main mb-2">
              {t('cancellationPolicy')}
            </h2>
            <p className="text-sm text-text-main">
              {policyLabel}
            </p>
          </section>

          {/* Como chegar */}
          <section className="bg-surface rounded-xl border border-white/10 p-5">
            <h2 className="font-display font-semibold text-text-main mb-3 flex items-center gap-2">
              <MapPin size={16} className="text-primary" />
              {t('directions')}
            </h2>
            <p className="text-sm text-text-main mb-3">
              {booking.property.address}
              <br />
              {booking.property.city}, {booking.property.country}
            </p>
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
            >
              <MapPin size={14} />
              {t('openMaps')}
            </a>
          </section>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <a
              href={`/api/guest/bookings/${booking.id}/pdf?code=${encodeURIComponent(booking.confirmationCode)}`}
              className="flex-1 flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-background font-semibold py-3 rounded-lg transition-colors text-sm"
            >
              <Download size={15} />
              {t('downloadPdf')}
            </a>
            <Link
              href="/login"
              className="flex-1 flex items-center justify-center gap-2 border border-white/10 text-text-main font-semibold py-3 rounded-lg hover:bg-white/5 transition-colors text-sm"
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
  const confirmationCode = decodeURIComponent(code)
  // A code alone never renders guest data: it needs the cookie set by a verified email + code lookup
  const token = (await cookies()).get(guestAccessCookieName(confirmationCode))?.value

  let booking: GuestBooking | null = null
  try {
    booking = await findGuestBookingWithAccess(confirmationCode, token)
  } catch (error) {
    // e.g. no signing secret configured: fail closed to the same card as an unknown code
    logError('guest/portal:access', error)
  }

  if (!booking) return <NotFound />
  return <BookingDetail booking={booking} />
}
