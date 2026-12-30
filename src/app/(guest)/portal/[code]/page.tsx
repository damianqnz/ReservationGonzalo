import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  Flag,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  SearchX,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import {
  findContactPhone,
  findGuestBookingWithAccess,
  findGuestStayAccess,
  guestAccessCookieName,
} from '@/domains/booking/services/guestService'
import type { GuestBooking } from '@/domains/booking/types'
import { guestStayState, type GuestStayState } from '@/domains/booking/lib/accessRelease'
import { AccessCard } from '@/domains/booking/components/portal/AccessCard'
import { CopyButton } from '@/domains/booking/components/portal/CopyButton'
import { card, pressable, screen } from '@/domains/booking/components/portal/styles'
import { getFinalPrice } from '@/domains/pricing/services/finalPrice'
import { resolveImageUrl } from '@/shared/lib/cloudinary'
import { logError } from '@/shared/lib/logger'
import { contactEmail } from '@/shared/lib/contact'
import { resolveLocale, TIME_ZONE, type Locale } from '@/i18n/config'

export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } }

const INTL_LOCALES: Record<Locale, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Stay dates are calendar days stored as UTC midnight. */
function formatDate(date: Date, locale: Locale) {
  return new Date(date).toLocaleDateString(INTL_LOCALES[locale], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function formatMoment(date: Date, locale: Locale) {
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  }).format(date)
}

function formatEUR(value: number, locale: Locale, currency = 'EUR') {
  return new Intl.NumberFormat(INTL_LOCALES[locale], {
    style: 'currency',
    currency,
  }).format(value)
}

const STATES: Record<GuestStayState, { key: string; Icon: LucideIcon; tone: string }> = {
  confirmed: { key: 'stateConfirmed', Icon: CheckCircle2, tone: 'text-green-400' },
  pending: { key: 'statePending', Icon: Clock, tone: 'text-yellow-300' },
  cancelled: { key: 'stateCancelled', Icon: Ban, tone: 'text-red-300' },
  refunded: { key: 'stateRefunded', Icon: RotateCcw, tone: 'text-blue-300' },
  past: { key: 'statePast', Icon: Flag, tone: 'text-text-muted' },
  noShow: { key: 'stateNoShow', Icon: Ban, tone: 'text-text-muted' },
}

const PAYMENT_STATUS_KEYS: Record<string, string> = {
  UNPAID: 'paymentUnpaid',
  PARTIAL: 'paymentPartial',
  PAID: 'paymentPaid',
  REFUNDED: 'paymentRefunded',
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
    <div className={`flex items-center justify-between gap-3 text-sm ${bold ? 'font-medium' : ''}`}>
      <span>{label}</span>
      <span className={`tabular-nums ${negative ? 'text-green-400' : ''}`}>{value}</span>
    </div>
  )
}

// ── Not found ─────────────────────────────────────────────────────────────────

async function NotFound() {
  const t = await getTranslations('Guest.portalDetail')
  return (
    <main className={`${screen} flex flex-col items-center justify-center px-6 text-center`}>
      <SearchX size={40} className="mb-4 text-text-muted" aria-hidden />
      <h1 className="mb-2 font-display text-2xl">{t('notFoundTitle')}</h1>
      <p className="mb-8 max-w-sm text-sm leading-relaxed text-text-muted">{t('notFoundDesc')}</p>
      <Link
        href="/login?tab=guest"
        className={`flex h-12 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-medium text-background ${pressable}`}
      >
        {t('tryAgain')}
      </Link>
    </main>
  )
}

// ── Booking detail ─────────────────────────────────────────────────────────────

type Stay = Awaited<ReturnType<typeof findGuestStayAccess>>

async function BookingDetail({ booking, stay, phone }: { booking: GuestBooking; stay: Stay | 'unavailable'; phone: string | null }) {
  const t = await getTranslations('Guest.portalDetail')
  const email = contactEmail()
  const locale = resolveLocale(await getLocale())
  const coverImage = booking.property.images[0]
  const state = guestStayState({ ...booking, checkOutTime: booking.property.checkOutTime })
  const { key, Icon, tone } = STATES[state]
  // Codes exist only for stays still ahead; a closed booking has no "how to get in"
  const ahead = state === 'confirmed' || state === 'pending'
  const loaded = stay === 'unavailable' ? null : stay
  const releaseAt = loaded?.release.releaseAt
  const paymentKey = PAYMENT_STATUS_KEYS[booking.paymentStatus]
  const policyKey = POLICY_KEYS[booking.property.cancellationPolicy]
  const roomTypeKey = booking.room ? ROOM_TYPE_KEYS[booking.room.type] : undefined
  const subtotal = booking.pricePerNight * booking.nights
  const mapsUrl = `https://maps.google.com/?q=${encodeURIComponent(
    `${booking.property.address}, ${booking.property.city}`
  )}`

  return (
    <main className={screen}>
      <div className="mx-auto max-w-xl space-y-4 px-4 pt-2">
        <Link
          href="/"
          className={`inline-flex h-11 items-center gap-2 text-sm text-text-muted ${pressable}`}
        >
          <ArrowLeft size={16} aria-hidden />
          ReservationGonzalo
        </Link>

        {/* State first */}
        <header>
          <Icon size={32} className={`mb-3 ${tone}`} aria-hidden />
          <h1 className="font-display text-3xl leading-tight">{t(`${key}Title`)}</h1>
          <p className="mt-2 text-sm leading-relaxed text-text-muted">{t(`${key}Desc`)}</p>
        </header>

        {coverImage && (
          <div className="aspect-video w-full overflow-hidden rounded-2xl">
            <img
              src={resolveImageUrl(coverImage, { width: 900 })}
              alt={coverImage.alt ?? booking.property.title}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        <div>
          <h2 className="font-display text-xl">{booking.property.title}</h2>
          {booking.room && (
            <p className="text-sm text-text-muted">
              {booking.room.name} · {roomTypeKey ? t(roomTypeKey) : booking.room.type}
            </p>
          )}
          <div className="mt-1 flex items-center justify-between gap-3">
            <p className="min-w-0 text-sm">
              <span className="text-text-muted">{t('confirmationCode')} </span>
              <span className="select-all font-medium tracking-wider">{booking.confirmationCode}</span>
            </p>
            <CopyButton
              kind="reference"
              value={booking.confirmationCode}
              label={t('copyValue', { label: t('confirmationCode') })}
              copiedLabel={t('copied')}
            />
          </div>
        </div>

        <section className={card} aria-labelledby="stay-dates">
          <h2 id="stay-dates" className="sr-only">
            {t('stayDates')}
          </h2>
          <div className="grid grid-cols-2 divide-x divide-line">
            {(
              [
                ['checkIn', booking.checkIn, t('checkInFrom', { time: booking.property.checkInTime })],
                ['checkOut', booking.checkOut, t('checkOutUntil', { time: booking.property.checkOutTime })],
              ] as const
            ).map(([label, date, time], index) => (
              <div key={label} className={index === 0 ? 'pr-4' : 'pl-4'}>
                <p className="mb-1 text-xs uppercase tracking-wider text-text-muted">{t(label)}</p>
                <p className="text-sm font-medium first-letter:uppercase">{formatDate(date, locale)}</p>
                <p className="text-xs text-text-muted">{time}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 flex items-center gap-2 border-t border-line pt-4 text-sm">
            <Users size={14} className="text-text-muted" aria-hidden />
            {t('nights', { count: booking.nights })} · {t('guests', { count: booking.guestCount })}
          </p>
        </section>

        {ahead && loaded && (
          <AccessCard
            t={t}
            release={loaded.release}
            access={loaded.access}
            when={releaseAt ? formatMoment(releaseAt, locale) : null}
          />
        )}
        {ahead && stay === 'unavailable' && (
          <p role="alert" className={`${card} text-sm leading-relaxed`}>{t('accessUnavailable')}</p>
        )}

        <section className={card}>
          <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
            <MapPin size={18} className="text-primary" aria-hidden />
            {t('directions')}
          </h2>
          <p className="mb-4 text-sm leading-relaxed">
            {booking.property.address}
            <br />
            {booking.property.city}, {booking.property.country}
          </p>
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className={`flex h-12 items-center justify-center gap-2 rounded-xl border border-line-strong text-sm font-medium ${pressable}`}
          >
            <MapPin size={16} aria-hidden />
            {t('openMaps')}
          </a>
        </section>

        <section className={card}>
          <h2 className="mb-2 font-display text-lg">{t('contactTitle')}</h2>
          <p className={`text-sm leading-relaxed text-text-muted ${email || phone ? 'mb-4' : ''}`}>
            {t(email ? 'contactDesc' : phone ? 'contactPhoneDesc' : 'contactNone')}
          </p>
          {(email || phone) && (
            <a
              href={email ? `mailto:${email}?subject=${encodeURIComponent(booking.confirmationCode)}` : `tel:${phone!.replace(/[^\d+]/g, '')}`}
              className={`flex h-12 items-center justify-center gap-2 rounded-xl border border-line-strong text-sm font-medium ${pressable}`}
            >
              {email ? <Mail size={16} aria-hidden /> : <Phone size={16} aria-hidden />}
              {email ?? phone}
            </a>
          )}
        </section>

        <section className={card}>
          <h2 className="mb-4 font-display text-lg">{t('priceSummary')}</h2>
          <div className="space-y-2.5">
            <PriceRow
              label={t('priceNightLine', {
                price: formatEUR(booking.pricePerNight, locale),
                count: booking.nights,
              })}
              value={formatEUR(subtotal, locale)}
            />
            {booking.cleaningFee > 0 && (
              <PriceRow label={t('cleaning')} value={formatEUR(booking.cleaningFee, locale)} />
            )}
            {booking.securityDeposit > 0 && (
              <PriceRow label={t('securityDeposit')} value={formatEUR(booking.securityDeposit, locale)} />
            )}
            {(booking.discountAmount ?? 0) > 0 && (
              <PriceRow
                label={t('discount')}
                value={`-${formatEUR(booking.discountAmount ?? 0, locale)}`}
                negative
              />
            )}
            <div className="border-t border-line pt-2">
              <PriceRow
                label={t(booking.paymentStatus === 'PAID' ? 'totalPaid' : 'total')}
                value={`${formatEUR(getFinalPrice(booking), locale)} ${booking.currency}`}
                bold
              />
            </div>
            <p className="flex items-center justify-between text-xs text-text-muted">
              <span>{t('paymentStatus')}</span>
              <span>{paymentKey ? t(paymentKey) : booking.paymentStatus}</span>
            </p>
          </div>
          <p className="mt-4 flex items-center justify-between border-t border-line pt-4 text-sm">
            <span className="text-text-muted">{t('cancellationPolicy')}</span>
            <span>{policyKey ? t(policyKey) : booking.property.cancellationPolicy}</span>
          </p>
        </section>

        <a
          href={`/api/guest/bookings/${booking.id}/pdf?code=${encodeURIComponent(booking.confirmationCode)}`}
          className={`flex h-12 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-background ${pressable}`}
        >
          <Download size={16} aria-hidden />
          {t('downloadPdf')}
        </a>
      </div>
    </main>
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
  let stay: Stay | 'unavailable' = null
  let phone: string | null = null
  try {
    booking = await findGuestBookingWithAccess(confirmationCode, token)
    if (booking) {
      stay = await findGuestStayAccess(booking.id).catch((error: unknown) => {
        logError('guest/portal:stayAccess', error)
        return 'unavailable' as const
      })
      if (!contactEmail()) phone = await findContactPhone(booking.id)
    }
  } catch (error) {
    // e.g. no signing secret configured: fail closed to the same card as an unknown code
    logError('guest/portal:access', error)
  }

  if (!booking) return <NotFound />
  return <BookingDetail booking={booking} stay={stay} phone={phone} />
}
