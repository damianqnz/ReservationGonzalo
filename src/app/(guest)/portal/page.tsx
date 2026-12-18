'use client'

import { useEffect, useState, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Calendar, MapPin, Euro } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import type { GuestBooking } from '@/domains/booking/types'
import { resolveLocale, type Locale } from '@/i18n/config'

const INTL_LOCALES: Record<Locale, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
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

function StatusBadge({ status }: { status: string }) {
  const t = useTranslations('Guest.portal')
  const key = STATUS_KEYS[status]
  const label = key ? t(key) : status
  const className = STATUS_CLASSES[status] ?? 'bg-white/5 text-text-main'
  return (
    <span
      className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold ${className}`}
    >
      {label}
    </span>
  )
}

// ── Booking card ─────────────────────────────────────────────────────────────

function BookingCard({ booking }: { booking: GuestBooking }) {
  const t = useTranslations('Guest.portal')
  const locale = resolveLocale(useLocale())
  const checkIn = new Date(booking.checkIn).toLocaleDateString(INTL_LOCALES[locale], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const checkOut = new Date(booking.checkOut).toLocaleDateString(INTL_LOCALES[locale], {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const total = new Intl.NumberFormat(INTL_LOCALES[locale], {
    style: 'currency',
    currency: booking.currency,
  }).format(booking.totalPrice)

  const coverImage = booking.property.images[0]

  return (
    <article className="bg-surface rounded-xl border border-white/10 overflow-hidden hover:shadow-md transition-shadow">
      {coverImage && (
        <div className="aspect-video w-full overflow-hidden">
          <img
            src={coverImage.url}
            alt={coverImage.alt ?? booking.property.title}
            className="w-full h-full object-cover"
          />
        </div>
      )}
      <div className="p-5">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-primary mb-0.5">
              {booking.confirmationCode}
            </p>
            <h2 className="font-display font-semibold text-text-main leading-snug">
              {booking.property.title}
            </h2>
            {booking.room && (
              <p className="text-sm text-text-muted mt-0.5">{booking.room.name}</p>
            )}
          </div>
          <StatusBadge status={booking.status} />
        </div>

        <div className="space-y-2 mb-4">
          <div className="flex items-center gap-2 text-sm text-text-main">
            <Calendar size={14} className="shrink-0 text-text-muted" />
            <span>
              {checkIn} → {checkOut}
            </span>
            <span className="text-text-muted">· {t('nights', { count: booking.nights })}</span>
          </div>
          <div className="flex items-center gap-2 text-sm text-text-main">
            <MapPin size={14} className="shrink-0 text-text-muted" />
            <span>
              {booking.property.city}, {booking.property.country}
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm font-semibold text-text-main">
            <Euro size={14} className="shrink-0 text-text-muted" />
            <span>{total}</span>
          </div>
        </div>

        <Link
          href={`/portal/${booking.confirmationCode}`}
          className="block w-full text-center bg-primary hover:bg-primary/90 text-background text-sm font-semibold py-2.5 rounded-lg transition-colors"
        >
          {t('viewDetails')}
        </Link>
      </div>
    </article>
  )
}

// ── Main content ─────────────────────────────────────────────────────────────

function PortalListContent() {
  const t = useTranslations('Guest.portal')
  const searchParams = useSearchParams()
  const router = useRouter()
  const email = searchParams.get('email')

  const [bookings, setBookings] = useState<GuestBooking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!email) {
      router.replace('/login')
      return
    }

    let cancelled = false

    async function load() {
      try {
        const res = await fetch(
          `/api/guest/bookings?email=${encodeURIComponent(email!)}`
        )
        const json = await res.json()

        if (cancelled) return

        if (!res.ok) {
          if (res.status === 429) {
            setError(t('errorTooMany'))
          } else {
            setError(t('errorLoad'))
          }
          return
        }

        setBookings(json.data ?? [])
      } catch {
        if (!cancelled) setError(t('errorLoad'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [email, router, t])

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

        <h1 className="font-display text-2xl font-semibold text-text-main mb-1">
          {t('title')}
        </h1>
        {email && (
          <p className="text-sm text-text-muted mb-8">
            {t('associatedWith')} <span className="font-medium">{email}</span>
          </p>
        )}

        {loading && (
          <div className="text-center py-16 text-text-muted text-sm">
            {t('loading')}
          </div>
        )}

        {error && (
          <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3">
            {error}
          </div>
        )}

        {!loading && !error && bookings.length === 0 && (
          <div className="text-center py-16">
            <p className="text-text-muted text-sm">{t('empty')}</p>
            <Link
              href="/login"
              className="mt-4 inline-block text-sm font-semibold text-primary hover:underline"
            >
              {t('tryOther')}
            </Link>
          </div>
        )}

        {!loading && bookings.length > 0 && (
          <div className="grid gap-5">
            {bookings.map((b) => (
              <BookingCard key={b.id} booking={b} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Page export ──────────────────────────────────────────────────────────────

export default function PortalListPage() {
  const t = useTranslations('Guest.portal')
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-white/5 flex items-center justify-center text-text-muted text-sm">
          {t('loading')}
        </div>
      }
    >
      <PortalListContent />
    </Suspense>
  )
}
