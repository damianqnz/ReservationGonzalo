'use client'

import { useEffect, useState, useRef, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { Lock, Shield, Check, Tag, X } from 'lucide-react'
import { loadStripe } from '@stripe/stripe-js'
import { Elements, CardElement, useStripe, useElements } from '@stripe/react-stripe-js'
import { useLocale, useTranslations } from 'next-intl'
import { resolveLocale, type Locale } from '@/i18n/config'
import { resolveGuestBreakdown } from '@/domains/booking/lib/guestBreakdown'
import { getFinalPrice, getNightsTotal } from '@/domains/pricing/services/finalPrice'
import { confirmationUrl } from './confirmationUrl'

// ─── Stripe (singleton outside component to avoid re-instantiation) ───────────

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '')

// ─── Types ────────────────────────────────────────────────────────────────────

interface Booking {
  id: string
  guestName: string
  guestEmail: string
  guestPhone: string | null
  guestCount: number
  adults: number | null
  children: number
  checkIn: string
  checkOut: string
  nights: number
  pricePerNight: number
  cleaningFee: number
  securityDeposit: number
  totalPrice: number
  discountAmount: number
  currency: string
  status: string
  paymentStatus: string
  expiresAt: string | null
  room?: { id: string } | null
  property: {
    id: string
    title: string
    slug: string
    city: string
    country: string
    cancellationPolicy: string
    images: { url: string; alt: string | null }[]
  } | null
}

interface PriceBreakdown {
  nights: number
  baseSubtotal: number
  weekendNights: number
  weekendMarkup: number
  subtotal: number
  longStayDiscount: number
  totalPrice: number
  pricePerNight: number
}

// ─── Constants ────────────────────────────────────────────────────────────────

const INTL_LOCALES: Record<Locale, string> = {
  pt: 'pt-PT',
  en: 'en-GB',
  es: 'es-ES',
}

const CANCELLATION_KEYS: Record<string, string> = {
  FLEXIBLE: 'cancellationFlexible',
  MODERATE: 'cancellationModerate',
  STRICT: 'cancellationStrict',
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatFullDate(iso: string, locale: Locale): string {
  const d = new Date(iso)
  const month = new Intl.DateTimeFormat(INTL_LOCALES[locale], {
    month: 'short',
    timeZone: 'UTC',
  })
    .format(d)
    .replace(/\.$/, '')
  return `${d.getUTCDate()} ${month} ${d.getUTCFullYear()}`
}

function formatCurrency(amount: number, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALES[locale], { style: 'currency', currency: 'EUR' }).format(amount)
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/** Property detail URL params carrying the stay dates and the guest breakdown. */
function propertySearchParams(b: Booking): URLSearchParams {
  const guests = resolveGuestBreakdown({
    adults: b.adults,
    children: b.children,
    guestCount: b.guestCount,
  })
  const p = new URLSearchParams()
  p.set('checkIn', b.checkIn.split('T')[0])
  p.set('checkOut', b.checkOut.split('T')[0])
  p.set('adults', String(guests.adults))
  p.set('children', String(guests.children))
  return p
}

/** POST /api/checkout answers: a PaymentIntent to pay, or a booking confirmed because nothing is owed. */
type CheckoutResponse = {
  data:
    | { clientSecret: string }
    | { confirmedWithoutPayment: true; bookingId: string }
    | null
  error: string | null
  /** Stable machine-readable error code (see CheckoutErrorCode on the server). */
  code?: string
}

const PAYMENT_IN_PROGRESS = 'PAYMENT_IN_PROGRESS'
/** The booking expired, was cancelled or is already paid: no payment can start. */
const BOOKING_NOT_PAYABLE = 'BOOKING_NOT_PAYABLE'
/** A free booking was submitted without accepted terms: the server changed nothing. */
const TERMS_REQUIRED = 'TERMS_REQUIRED'

/** Server error codes that map to a translated Guest.checkout message. */
const ERROR_CODE_KEYS: Record<string, string> = {
  BELOW_MINIMUM: 'errorBelowMinimum',
  COUPON_CONFLICT: 'errorCouponConflict',
  TERMS_REQUIRED: 'termsRequiredError',
  BOOKING_NOT_PAYABLE: 'notPayable',
}

/** Translates a server error by its code; falls back to the given text for unknown codes. */
function messageForCode(
  t: (key: string) => string,
  code: string | undefined,
  fallback: string,
): string {
  const key = code ? ERROR_CODE_KEYS[code] : undefined
  return key ? t(key) : fallback
}

// ─── Countdown Banner ─────────────────────────────────────────────────────────

function CountdownBanner({
  expiresAt,
  redirectUrl,
  onExpire,
}: {
  expiresAt: string
  redirectUrl: string
  onExpire: () => void
}) {
  const t = useTranslations('Guest.checkout')
  const router = useRouter()
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, new Date(expiresAt).getTime() - Date.now()),
  )
  const expired = remaining === 0

  useEffect(() => {
    // Already expired on mount
    if (remaining === 0) {
      onExpire()
      setTimeout(() => router.replace(redirectUrl), 3000)
      return
    }

    const interval = setInterval(() => {
      const left = Math.max(0, new Date(expiresAt).getTime() - Date.now())
      setRemaining(left)
      if (left === 0) {
        clearInterval(interval)
        onExpire()
        setTimeout(() => router.replace(redirectUrl), 3000)
      }
    }, 1000)

    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expiresAt, redirectUrl])

  if (expired) {
    return (
      <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-5 py-4 flex items-center gap-3">
        <span className="material-symbols-outlined text-red-400 text-[22px]">timer_off</span>
        <p className="text-[14px] font-medium text-red-400">
          {t('countdownExpired')}
        </p>
      </div>
    )
  }

  const isUrgent = remaining < 3 * 60 * 1000

  return (
    <div
      className={`rounded-xl border px-5 py-4 flex items-center justify-between gap-4 ${
        isUrgent ? 'bg-amber-500/10 border-amber-500/30' : 'bg-emerald-500/10 border-emerald-500/30'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`material-symbols-outlined text-[22px] ${
            isUrgent ? 'text-amber-400' : 'text-emerald-400'
          }`}
        >
          timer
        </span>
        <p className={`text-[14px] font-medium ${isUrgent ? 'text-amber-300' : 'text-emerald-300'}`}>
          {t('countdownReserved')}
        </p>
      </div>
      <span
        className={`font-mono font-bold text-[24px] tabular-nums shrink-0 ${
          isUrgent ? 'text-amber-400' : 'text-emerald-400'
        }`}
      >
        {formatCountdown(remaining)}
      </span>
    </div>
  )
}

// ─── Terms checkbox (shared by the paid and the free flow) ────────────────────

function TermsCheckbox({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const t = useTranslations('Guest.checkout')
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none">
      <div className="relative mt-0.5 shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only"
        />
        <div
          className={`w-5 h-5 rounded border-2 flex items-center justify-center transition ${
            checked ? 'bg-primary border-primary' : 'border-white/20 bg-surface'
          }`}
        >
          {checked && <Check size={12} className="text-background" strokeWidth={3} />}
        </div>
      </div>
      <span className="text-[13px] text-text-muted leading-relaxed">
        {t('termsAcceptPrefix')}{' '}
        <Link href="/terms" className="text-primary underline hover:no-underline">
          {t('termsLink')}
        </Link>{' '}
        {t('termsAcceptMiddle')}{' '}
        <Link href="/privacy" className="text-primary underline hover:no-underline">
          {t('privacyLink')}
        </Link>
      </span>
    </label>
  )
}

// ─── Free booking (100% coupon): confirmed only after the guest accepts the terms ──

function FreeConfirmForm({
  bookingId,
  expired,
  onPaymentInProgress,
}: {
  bookingId: string
  expired: boolean
  onPaymentInProgress: () => void
}) {
  const t = useTranslations('Guest.checkout')
  const router = useRouter()
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleConfirm() {
    if (!termsAccepted || confirming || expired) return
    setConfirming(true)
    setError(null)
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookingId,
          successUrl: `${window.location.origin}/confirmacion?bookingId=${bookingId}`,
          cancelUrl: `${window.location.origin}/checkout?bookingId=${bookingId}`,
          termsAccepted: true,
        }),
      })
      const json = (await res.json()) as CheckoutResponse
      if (json.code === PAYMENT_IN_PROGRESS) {
        onPaymentInProgress()
        return
      }
      if (!res.ok || json.error || !json.data || !('confirmedWithoutPayment' in json.data)) {
        setError(
          messageForCode(t, json.code, typeof json.error === 'string' ? json.error : t('paymentProcessError')),
        )
        setConfirming(false)
        return
      }
      router.push(confirmationUrl(json.data.bookingId))
    } catch {
      setError(t('connectionRetry'))
      setConfirming(false)
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-[14px] text-text-muted">{t('freeBookingNotice')}</p>

      <TermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />

      {error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-[13px] text-red-400">
          {error}
        </div>
      )}

      <button
        onClick={handleConfirm}
        disabled={!termsAccepted || confirming || expired}
        className="w-full h-14 rounded-xl bg-primary text-background font-bold text-[16px] shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        {confirming ? (
          <>
            <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            {t('processing')}
          </>
        ) : (
          <>
            <Check size={18} />
            {t('confirmFree')}
          </>
        )}
      </button>
    </div>
  )
}

// ─── Payment Form (must be inside <Elements> context) ─────────────────────────

const CARD_ELEMENT_OPTIONS: React.ComponentProps<typeof CardElement>['options'] = {
  style: {
    base: {
      fontSize: '16px',
      color: '#f3eadb',
      fontFamily: 'inherit',
      '::placeholder': { color: '#9e9889' },
    },
    invalid: { color: '#f87171' },
  },
}

function PaymentForm({
  clientSecret,
  totalPrice,
  bookingId,
  expired,
  couponStored,
  onDiscountChange,
  onCouponStored,
}: {
  clientSecret: string
  totalPrice: number
  bookingId: string
  expired: boolean
  /** A coupon is already recorded on the booking: it cannot be changed or removed. */
  couponStored: boolean
  onDiscountChange: (discount: number) => void
  onCouponStored: (discount: number) => void
}) {
  const t = useTranslations('Guest.checkout')
  const locale = resolveLocale(useLocale())
  const stripe = useStripe()
  const elements = useElements()
  const router = useRouter()
  const [cardComplete, setCardComplete] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [paying, setPaying] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)

  // Coupon state
  const [couponCode, setCouponCode] = useState('')
  const [couponValidating, setCouponValidating] = useState(false)
  const [couponError, setCouponError] = useState<string | null>(null)
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string
    discount: number
    finalPrice: number
    description: string
  } | null>(null)

  const finalTotal = appliedCoupon ? appliedCoupon.finalPrice : totalPrice

  async function handleValidateCoupon() {
    const code = couponCode.trim().toUpperCase()
    if (!code) return
    setCouponValidating(true)
    setCouponError(null)
    try {
      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, bookingId }),
      })
      const json = await res.json() as { data: { valid: boolean; discount?: number; finalPrice?: number; description?: string; error?: string; code?: string } | null; error: string | null; code?: string }
      if (!res.ok || json.error || !json.data) {
        setCouponError(
          messageForCode(t, json.code, typeof json.error === 'string' ? json.error : t('couponValidateError')),
        )
        return
      }
      const v = json.data
      if (!v.valid) {
        setCouponError(messageForCode(t, v.code, v.error ?? t('couponInvalid')))
        return
      }
      const discount = v.discount ?? 0
      const finalPrice = v.finalPrice ?? totalPrice
      const description = v.description ?? code
      setAppliedCoupon({ code, discount, finalPrice, description })
      onDiscountChange(discount)
    } catch {
      setCouponError(t('connectionRetry'))
    } finally {
      setCouponValidating(false)
    }
  }

  function removeCoupon() {
    setAppliedCoupon(null)
    setCouponCode('')
    setCouponError(null)
    onDiscountChange(0)
  }

  async function handlePay() {
    if (!stripe || !elements || !(cardComplete || finalTotal === 0) || !termsAccepted || expired) return

    setPaying(true)
    setPayError(null)

    // Apply coupon before payment if one is queued
    if (appliedCoupon) {
      try {
        const res = await fetch('/api/coupons/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: appliedCoupon.code, bookingId }),
        })
        const json = await res.json() as { data: { discount: number } | null; error: string | null; code?: string }
        if (!res.ok || json.error || !json.data) {
          setPayError(messageForCode(t, json.code, json.error ?? t('couponApplyError')))
          setPaying(false)
          return
        }
        // Recorded now: a retry after a declined card must not apply it a second time
        onCouponStored(json.data.discount)
        setAppliedCoupon(null)
      } catch {
        setPayError(t('couponApplyErrorRetry'))
        setPaying(false)
        return
      }
    }

    if (finalTotal === 0) {
      // Nothing left to pay (100% coupon): the server confirms the booking without Stripe
      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookingId,
            successUrl: `${window.location.origin}/confirmacion?bookingId=${bookingId}`,
            cancelUrl: `${window.location.origin}/checkout?bookingId=${bookingId}`,
            termsAccepted: true, // handlePay is only reachable once the terms checkbox is ticked
          }),
        })
        const json = (await res.json()) as CheckoutResponse
        if (json.code === PAYMENT_IN_PROGRESS) {
          // A payment of this booking already went through: go to the confirmation with its proof
          router.push(confirmationUrl(bookingId, clientSecret))
          return
        }
        if (!res.ok || json.error || !json.data || !('confirmedWithoutPayment' in json.data)) {
          setPayError(
            messageForCode(t, json.code, typeof json.error === 'string' ? json.error : t('paymentProcessError')),
          )
          setPaying(false)
          return
        }
        router.push(confirmationUrl(json.data.bookingId))
      } catch {
        setPayError(t('connectionRetry'))
        setPaying(false)
      }
      return
    }

    const cardElement = elements.getElement(CardElement)
    if (!cardElement) {
      setPayError(t('internalCardError'))
      setPaying(false)
      return
    }

    const { error } = await stripe.confirmCardPayment(clientSecret, {
      payment_method: { card: cardElement },
    })

    if (error) {
      // Stripe answers this code once the PaymentIntent was cancelled (hold released)
      setPayError(
        error.code === 'payment_intent_unexpected_state' ? t('notPayable') : (error.message ?? t('paymentProcessError')),
      )
      setPaying(false)
      return
    }

    // Stripe webhook confirms — redirect to confirmation page
    // The client secret (and the payment intent id inside it) is the proof the confirmation page verifies
    router.push(confirmationUrl(bookingId, clientSecret))
  }

  const canPay = !!(stripe && (cardComplete || finalTotal === 0) && termsAccepted && !paying && !expired)

  return (
    <div className="space-y-5">
      {/* Card element — always visible once clientSecret is ready */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-[13px] font-semibold text-text-main">{t('cardLabel')}</label>
          <span className="text-[11px] font-medium text-text-muted bg-surface px-2 py-0.5 rounded">
            Powered by Stripe
          </span>
        </div>
        <div className="border border-white/20 rounded-lg p-4 bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition">
          <CardElement
            options={CARD_ELEMENT_OPTIONS}
            onChange={(e) => {
              setCardComplete(e.complete)
              if (e.error) setPayError(e.error.message ?? null)
              else setPayError(null)
            }}
          />
        </div>
        {process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_') && (
          <p className="text-[11px] text-text-muted mt-1.5">
            {t('testCardPrefix')} <span className="font-mono">4242 4242 4242 4242</span> {t('testCardSuffix')}
          </p>
        )}
      </div>

      {/* Coupon section */}
      {!couponStored && (
      <div className="space-y-2">
        <label className="text-[13px] font-semibold text-text-main flex items-center gap-1.5">
          <Tag size={14} />
          {t('couponLabel')}
        </label>

        {appliedCoupon ? (
          <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
            <div>
              <p className="text-[13px] font-semibold text-emerald-300 font-mono">{appliedCoupon.code}</p>
              <p className="text-[12px] text-emerald-400">{appliedCoupon.description} — {t('couponDiscountAmount', { amount: formatCurrency(appliedCoupon.discount, locale) })}</p>
            </div>
            <button
              onClick={removeCoupon}
              className="ml-3 text-emerald-400 hover:text-emerald-300 transition-colors"
              aria-label={t('couponRemoveAria')}
            >
              <X size={18} />
            </button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCouponError(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') handleValidateCoupon() }}
              placeholder={t('couponPlaceholder')}
              className="flex-1 h-10 px-3 rounded-lg border border-white/20 text-[14px] font-mono bg-surface placeholder:text-text-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              disabled={couponValidating}
            />
            <button
              onClick={handleValidateCoupon}
              disabled={!couponCode.trim() || couponValidating}
              className="h-10 px-4 rounded-lg bg-primary text-background text-[13px] font-semibold hover:bg-primary/90 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5 shrink-0"
            >
              {couponValidating ? (
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : t('couponApply')}
            </button>
          </div>
        )}

        {couponError && (
          <p className="text-[12px] text-red-400">{couponError}</p>
        )}
        <p className="text-[11px] text-text-muted">{t('couponNightsOnly')}</p>
      </div>
      )}

      <TermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />

      {/* Payment error */}
      {payError && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-[13px] text-red-400">
          {payError}
        </div>
      )}

      {/* Submit button */}
      <button
        onClick={handlePay}
        disabled={!canPay}
        className="w-full h-14 rounded-xl bg-primary text-background font-bold text-[16px] shadow-lg shadow-primary/20 hover:bg-primary/90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        {paying ? (
          <>
            <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            {t('processing')}
          </>
        ) : (
          <>
            <Lock size={18} />
            {t('confirmPay', { total: formatCurrency(finalTotal, locale) })}
          </>
        )}
      </button>

      <div className="flex items-center justify-center gap-2 text-[12px] text-text-muted">
        <Shield size={13} />
        <span>{t('secureSsl')}</span>
      </div>
    </div>
  )
}

// ─── Summary Panel ────────────────────────────────────────────────────────────

function SummaryPanel({
  booking,
  discount,
  pricing,
}: {
  booking: Booking
  discount: number
  pricing: PriceBreakdown | null
}) {
  const t = useTranslations('Guest.checkout')
  const locale = resolveLocale(useLocale())
  const { property } = booking
  const guests = resolveGuestBreakdown({
    adults: booking.adults,
    children: booking.children,
    guestCount: booking.guestCount,
  })
  const coverImage = property?.images[0] ?? null
  const nightsTotal = getNightsTotal(booking)
  // Today's rules may differ from those the booking was priced with: split the nights only if they still match
  const breakdown = pricing && Math.round(pricing.totalPrice * 100) === Math.round(nightsTotal * 100) ? pricing : null
  const cancellationKey = property ? CANCELLATION_KEYS[property.cancellationPolicy] : undefined
  const cancellationLabel = property
    ? (cancellationKey ? t(cancellationKey) : property.cancellationPolicy)
    : ''

  return (
    <div className="bg-surface rounded-2xl border border-white/10 overflow-hidden shadow-soft">
      {/* Cover image */}
      {coverImage ? (
        <div className="relative w-full h-44">
          <Image
            src={coverImage.url}
            alt={coverImage.alt ?? property?.title ?? ''}
            fill
            className="object-cover"
            sizes="(max-width: 1024px) 100vw, 480px"
          />
        </div>
      ) : (
        <div className="w-full h-28 bg-surface flex items-center justify-center">
          <span className="material-symbols-outlined text-[40px] text-text-muted">apartment</span>
        </div>
      )}

      <div className="p-5 space-y-4">
        {/* Property title + location */}
        <div>
          {property ? (
            <Link
              href={`/property/${property.slug}`}
              className="font-display font-semibold text-[17px] text-text-main hover:text-primary transition-colors line-clamp-2 leading-snug"
            >
              {property.title}
            </Link>
          ) : (
            <p className="font-display font-semibold text-[17px] text-text-main">{t('summaryPropertyFallback')}</p>
          )}
          {property && (
            <p className="text-[13px] text-text-muted mt-0.5">
              {property.city}, {property.country}
            </p>
          )}
        </div>

        <hr className="border-white/10" />

        {/* Booking dates */}
        <div className="space-y-2.5">
          <div className="flex justify-between text-[14px]">
            <span className="text-text-muted">{t('summaryCheckIn')}</span>
            <span className="font-medium">{formatFullDate(booking.checkIn, locale)}</span>
          </div>
          <div className="flex justify-between text-[14px]">
            <span className="text-text-muted">{t('summaryCheckOut')}</span>
            <span className="font-medium">{formatFullDate(booking.checkOut, locale)}</span>
          </div>
          <div className="flex justify-between text-[14px]">
            <span className="text-text-muted">{t('summaryDuration')}</span>
            <span className="font-medium">
              {t('nights', { count: booking.nights })}
            </span>
          </div>
          <div className="flex justify-between text-[14px]">
            <span className="text-text-muted">{t('summaryGuests')}</span>
            <span className="font-medium">
              {booking.children > 0
                ? t('guestsBreakdown', { adults: guests.adults, children: guests.children })
                : t('personCount', { count: booking.guestCount })}
            </span>
          </div>
        </div>

        <hr className="border-white/10" />

        {/* Price breakdown */}
        <div className="space-y-2.5">
          {breakdown ? (
            <>
              <div className="flex justify-between text-[14px] text-text-muted">
                <span>
                  {t('priceLine', {
                    price: formatCurrency(breakdown.baseSubtotal / breakdown.nights, locale),
                    count: booking.nights,
                  })}
                </span>
                <span>{formatCurrency(breakdown.baseSubtotal, locale)}</span>
              </div>
              {breakdown.weekendMarkup > 0 && (
                <div className="flex justify-between text-[14px] text-text-muted">
                  <span>{t('weekendSupplement')}</span>
                  <span>+{formatCurrency(breakdown.weekendMarkup, locale)}</span>
                </div>
              )}
              {breakdown.longStayDiscount > 0 && (
                <div className="flex justify-between text-[14px] text-emerald-400">
                  <span>{t('longStayDiscount')}</span>
                  <span>−{formatCurrency(breakdown.longStayDiscount, locale)}</span>
                </div>
              )}
            </>
          ) : (
            <div className="flex justify-between text-[14px] text-text-muted">
              <span>
                {t('priceLine', {
                  price: formatCurrency(booking.pricePerNight, locale),
                  count: booking.nights,
                })}
              </span>
              <span>{formatCurrency(nightsTotal, locale)}</span>
            </div>
          )}
          <div className="flex justify-between text-[14px] text-text-muted">
            <span>{t('cleaningFee')}</span>
            <span>{formatCurrency(booking.cleaningFee, locale)}</span>
          </div>
          {booking.securityDeposit > 0 && (
            <div className="flex justify-between text-[14px] text-text-muted">
              <span>{t('securityDeposit')}</span>
              <span>{formatCurrency(booking.securityDeposit, locale)}</span>
            </div>
          )}
          {property && (
            <div className="flex justify-between text-[14px] text-text-muted">
              <span>{t('cancellation')}</span>
              <span className="text-right max-w-[140px]">
                {cancellationLabel}
              </span>
            </div>
          )}
        </div>

        {discount > 0 && (
          <div className="flex justify-between text-[14px] text-emerald-400 font-medium">
            <span className="flex items-center gap-1"><Tag size={13} /> {t('couponDiscount')}</span>
            <span>−{formatCurrency(discount, locale)}</span>
          </div>
        )}

        <hr className="border-white/10" />

        {/* Total */}
        <div className="flex items-center justify-between">
          <span className="font-bold text-[16px] text-text-main">{t('total')}</span>
          <div className="text-right">
            {discount > 0 && (
              <p className="text-[13px] text-text-muted line-through">{formatCurrency(booking.totalPrice, locale)}</p>
            )}
            <span className="font-bold text-[22px] text-primary">
              {formatCurrency(getFinalPrice({ totalPrice: booking.totalPrice, discountAmount: discount }), locale)}
            </span>
          </div>
        </div>

        {/* Security badge */}
        <div className="flex items-center justify-center gap-2 text-[12px] text-text-muted bg-surface rounded-lg py-2.5">
          <Lock size={13} />
          <span>{t('securePayment')}</span>
        </div>
      </div>
    </div>
  )
}

// ─── Inner page (uses useSearchParams — requires Suspense boundary) ────────────

function CheckoutInner() {
  const t = useTranslations('Guest.checkout')
  const searchParams = useSearchParams()
  const router = useRouter()
  const bookingId = searchParams.get('bookingId') ?? ''

  const [booking, setBooking] = useState<Booking | null>(null)
  const [loadingBooking, setLoadingBooking] = useState(() => !!bookingId)
  const [bookingError, setBookingError] = useState<string | null>(() =>
    bookingId ? null : t('missingBookingId'),
  )
  const [notPayable, setNotPayable] = useState(false)

  const [clientSecret, setClientSecret] = useState<string | null>(null)
  const [loadingPayment, setLoadingPayment] = useState(false)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  // 409: a payment for this booking already succeeded or is processing — never start another
  const [paymentInProgress, setPaymentInProgress] = useState(false)
  // 400 TERMS_REQUIRED on load: nothing is owed, so there is no PaymentIntent — the guest must accept the terms to confirm
  const [freeBooking, setFreeBooking] = useState(false)

  const [expired, setExpired] = useState(false)
  const [appliedDiscount, setAppliedDiscount] = useState(0)
  const [pricing, setPricing] = useState<PriceBreakdown | null>(null)

  // Guard against double-calling the payment init in StrictMode
  const paymentInitRef = useRef(false)
  // One init attempt per bookingId: retryPaymentInit bumps this to re-fire the effect.
  // The effect must never re-run just because `router` or the translator got a new
  // identity — that re-fired POST /api/checkout and exhausted the rate limit (L14 R4-005).
  const [paymentInitAttempt, setPaymentInitAttempt] = useState(0)
  const routerRef = useRef(router)
  useEffect(() => {
    routerRef.current = router
  }, [router])
  const tRef = useRef(t)
  useEffect(() => {
    tRef.current = t
  }, [t])

  // ── Load booking ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!bookingId) return

    // Guest-safe summary: only a PENDING booking with a live payment hold is returned (404 otherwise)
    fetch(`/api/checkout/booking/${bookingId}`)
      .then(async (r) => ({ status: r.status, json: (await r.json()) as { data: Booking | null; error: string | null } }))
      .then(({ status, json }) => {
        if (status === 404 || !json.data) {
          // 404 covers expired, cancelled, paid and unknown bookings alike
          if (status === 404) setNotPayable(true)
          setBookingError(status === 404 ? t('notPayable') : (json.error ?? t('bookingNotFound')))
          return
        }

        const b = json.data

        // Already paid → go to confirmation
        if (b.paymentStatus === 'PAID') {
          router.replace(`/confirmacion?bookingId=${bookingId}`)
          return
        }

        // Terminal statuses
        if (b.status === 'CANCELLED' || b.status === 'COMPLETED') {
          setBookingError(t('cancelledCompleted'))
          return
        }

        // Already expired before loading
        if (b.expiresAt && new Date(b.expiresAt).getTime() <= Date.now()) {
          if (b.property?.slug) {
            const p = propertySearchParams(b)
            router.replace(`/property/${b.property.slug}?${p.toString()}`)
          } else {
            setBookingError(t('expiredSearch'))
          }
          return
        }

        setBooking(b)

        // Fetch pricing breakdown for detailed display
        if (b.property) {
          const p = new URLSearchParams({
            propertyId: b.property.id,
            checkIn: b.checkIn.split('T')[0],
            checkOut: b.checkOut.split('T')[0],
          })
          if (b.room?.id) p.set('roomId', b.room.id)
          fetch(`/api/pricing?${p.toString()}`)
            .then((r) => r.json())
            .then((pj: { data: PriceBreakdown | null; error: string | null }) => {
              if (pj.data) setPricing(pj.data)
            })
            .catch(() => {}) // degrade gracefully — totalPrice from booking remains authoritative
        }
      })
      .catch(() => setBookingError(t('loadBookingError')))
      .finally(() => setLoadingBooking(false))
  }, [bookingId, router, t])

  // ── Init Stripe PaymentIntent as soon as booking is ready ────────────────
  useEffect(() => {
    if (!booking || paymentInitRef.current || clientSecret) return
    paymentInitRef.current = true
    setLoadingPayment(true)

    const origin = window.location.origin

    fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookingId,
        successUrl: `${origin}/confirmacion?bookingId=${bookingId}`,
        cancelUrl: `${origin}/checkout?bookingId=${bookingId}`,
      }),
    })
      .then((r) => r.json())
      .then((json: CheckoutResponse) => {
        const t = tRef.current
        if (json.code === PAYMENT_IN_PROGRESS) {
          // No payment proof is available on a fresh page load: explain and point to the guest login
          setPaymentInProgress(true)
          return
        }
        if (json.code === TERMS_REQUIRED) {
          // Free booking: the server refused to confirm it without accepted terms and changed nothing.
          // Never confirm on load; show the terms + confirm step instead.
          setFreeBooking(true)
          return
        }
        if (json.code === BOOKING_NOT_PAYABLE) {
          setNotPayable(true)
          setBookingError(t('notPayable'))
          setBooking(null)
          return
        }
        if (json.error || !json.data) {
          setPaymentError(
            messageForCode(t, json.code, typeof json.error === 'string' ? json.error : t('paymentInitFallback')),
          )
          return
        }
        if ('confirmedWithoutPayment' in json.data) {
          // Nothing to pay (100% coupon already applied): the booking is confirmed
          routerRef.current.replace(confirmationUrl(json.data.bookingId))
          return
        }
        setClientSecret(json.data.clientSecret)
      })
      .catch(() => setPaymentError(tRef.current('connectionRetry')))
      .finally(() => setLoadingPayment(false))
  }, [booking, bookingId, clientSecret, paymentInitAttempt])

  // ── Retry payment init ───────────────────────────────────────────────────
  function retryPaymentInit() {
    paymentInitRef.current = false
    setPaymentError(null)
    setPaymentInitAttempt((n) => n + 1) // re-fires the init effect for this bookingId
  }

  const missingBookingId = !bookingId
  const showLoading = !missingBookingId && loadingBooking
  const shownError = missingBookingId ? t('missingBookingId') : bookingError

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="bg-background text-text-main antialiased min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-surface/90 backdrop-blur-md">
        <div className="container-main flex h-16 items-center justify-between">
          <Link
            href="/"
            className="font-display font-bold text-[18px] tracking-tight text-text-main"
          >
            ReservationGonzalo
          </Link>
          <div className="flex items-center gap-1.5 text-[13px] text-text-muted">
            <Shield size={14} />
            <span>{t('secureCheckout')}</span>
          </div>
        </div>
      </header>

      <main className="container-main py-8">
        {/* Title */}
        <div className="flex items-center gap-3 mb-8">
          <Link
            href="/"
            className="w-9 h-9 flex items-center justify-center rounded-full border border-white/10 bg-surface hover:bg-surface transition-colors"
            aria-label={t('backAria')}
          >
            <span className="material-symbols-outlined text-[20px]">chevron_left</span>
          </Link>
          <h1 className="text-[22px] font-display font-bold text-text-main">{t('pageTitle')}</h1>
        </div>

        {/* ── Loading ────────────────────────────────────────────────────── */}
        {showLoading && (
          <div className="flex items-center justify-center py-24 gap-3">
            <span className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
            <span className="text-[15px] text-text-muted">{t('loadingBooking')}</span>
          </div>
        )}

        {/* ── Error ──────────────────────────────────────────────────────── */}
        {!showLoading && shownError && (
          <div className="max-w-sm mx-auto rounded-2xl bg-red-500/10 border border-red-500/30 px-6 py-10 text-center">
            <span className="material-symbols-outlined text-[52px] text-red-400">error</span>
            <p className="text-red-400 font-medium mt-3 mb-6 text-[15px]">{shownError}</p>
            <Link
              href="/"
              className="inline-block text-[14px] font-bold text-primary border border-primary rounded-lg px-5 py-2.5 hover:bg-primary/5 transition-colors"
            >
              {notPayable ? t('bookAgain') : t('backHome')}
            </Link>
          </div>
        )}

        {/* ── Main layout ────────────────────────────────────────────────── */}
        {!showLoading && booking && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">

            {/* ── LEFT: form ─────────────────────────────────────────────── */}
            <div className="lg:col-span-7 space-y-4">

              {/* Countdown */}
              {booking.expiresAt && (
                <CountdownBanner
                  expiresAt={booking.expiresAt}
                  redirectUrl={(() => {
                    const slug = booking.property?.slug ?? ''
                    const p = propertySearchParams(booking)
                    return `/property/${slug}?${p.toString()}`
                  })()}
                  onExpire={() => setExpired(true)}
                />
              )}

              {/* Section 1 — Guest details (read-only, from booking) */}
              <div className="bg-surface rounded-2xl border border-white/10 p-5 space-y-4">
                <h2 className="font-display font-semibold text-[17px] text-text-main">
                  {t('guestDetailsTitle')}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted mb-0.5">
                      {t('labelName')}
                    </p>
                    <p className="text-[15px] font-medium text-text-main">{booking.guestName}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted mb-0.5">
                      {t('labelEmail')}
                    </p>
                    <p className="text-[15px] font-medium text-text-main">{booking.guestEmail}</p>
                  </div>
                  {booking.guestPhone && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted mb-0.5">
                        {t('labelPhone')}
                      </p>
                      <p className="text-[15px] font-medium text-text-main">
                        {booking.guestPhone}
                      </p>
                    </div>
                  )}
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted mb-0.5">
                      {t('labelGuests')}
                    </p>
                    <p className="text-[15px] font-medium text-text-main">
                      {booking.children > 0
                        ? t('guestsBreakdown', {
                            adults: resolveGuestBreakdown({
                              adults: booking.adults,
                              children: booking.children,
                              guestCount: booking.guestCount,
                            }).adults,
                            children: booking.children,
                          })
                        : t('personCount', { count: booking.guestCount })}
                    </p>
                  </div>
                </div>
              </div>

              {/* Section 2 — Payment */}
              <div className="bg-surface rounded-2xl border border-white/10 p-5 space-y-4">
                <h2 className="font-display font-semibold text-[17px] text-text-main">
                  {t('paymentTitle')}
                </h2>

                {/* Loading Stripe */}
                {loadingPayment && (
                  <div className="flex items-center gap-2.5 text-[14px] text-text-muted py-6">
                    <span className="w-4 h-4 border-2 border-primary/30 border-t-primary rounded-full animate-spin shrink-0" />
                    {t('preparingPayment')}
                  </div>
                )}

                {/* Payment already in progress or completed (409) */}
                {paymentInProgress && !loadingPayment && (
                  <div role="status" className="rounded-lg bg-surface border border-primary/30 px-4 py-4 space-y-3">
                    <p className="text-[15px] font-semibold text-text-main">{t('paymentInProgressTitle')}</p>
                    <p className="text-[13px] text-text-muted">{t('paymentInProgressBody')}</p>
                    <Link
                      href="/login?tab=guest"
                      className="inline-block text-[14px] font-bold text-primary border border-primary rounded-lg px-5 py-2.5 hover:bg-primary/5 transition-colors"
                    >
                      {t('paymentInProgressLogin')}
                    </Link>
                  </div>
                )}

                {/* Stripe init error */}
                {paymentError && !loadingPayment && (
                  <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 space-y-2">
                    <p className="text-[13px] text-red-400">{paymentError}</p>
                    <button
                      onClick={retryPaymentInit}
                      className="text-[13px] font-semibold text-primary underline"
                    >
                      {t('retry')}
                    </button>
                  </div>
                )}

                {/* Free booking: terms + confirm, no card */}
                {freeBooking && !loadingPayment && (
                  <FreeConfirmForm
                    bookingId={bookingId}
                    expired={expired}
                    onPaymentInProgress={() => {
                      setFreeBooking(false)
                      setPaymentInProgress(true)
                    }}
                  />
                )}

                {/* CardElement — rendered immediately once clientSecret is ready */}
                {clientSecret && !loadingPayment && (
                  <Elements stripe={stripePromise}>
                    <PaymentForm
                      clientSecret={clientSecret}
                      totalPrice={getFinalPrice(booking)}
                      couponStored={booking.discountAmount > 0}
                      bookingId={bookingId}
                      expired={expired}
                      onDiscountChange={(discount) => setAppliedDiscount(discount)}
                      onCouponStored={(discount) => setBooking({ ...booking, discountAmount: discount })}
                    />
                  </Elements>
                )}
              </div>
            </div>

            {/* ── RIGHT: sticky summary ──────────────────────────────────── */}
            <div className="lg:col-span-5">
              <div className="lg:sticky lg:top-24">
                <SummaryPanel booking={booking} discount={booking.discountAmount || appliedDiscount} pricing={pricing} />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

// ─── Page export — Suspense boundary required for useSearchParams ─────────────

export default function CheckoutPage() {
  const t = useTranslations('Guest.checkout')
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen gap-3">
          <span className="w-6 h-6 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
          <span className="text-[15px] text-text-muted">{t('loading')}</span>
        </div>
      }
    >
      <CheckoutInner />
    </Suspense>
  )
}
