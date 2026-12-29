import { ExternalLink, Star } from 'lucide-react'
import { format } from 'date-fns'
import { enUS, es, pt } from 'date-fns/locale'
import { getLocale, getTranslations } from 'next-intl/server'
import { resolveLocale, type Locale } from '@/i18n/config'
import { getActivePropertyWithRoomsBySlug } from '@/domains/property/services/propertyService'
import { FEATURED_PROPERTY_SLUG } from '@/domains/property/lib/featuredProperty'
import { getPublishedReviewsForProperty, type PublicReview } from '@/domains/review/services/reviewService'

const DATE_FNS_LOCALES: Record<Locale, typeof pt> = {
  pt,
  en: enUS,
  es,
}

/** Stored review sources (WEBSITE / AIRBNB / BOOKING / MANUAL) → i18n key. */
const SOURCE_KEYS: Record<string, string> = {
  WEBSITE: 'website',
  AIRBNB: 'airbnb',
  BOOKING: 'booking',
  MANUAL: 'manual',
}

/** Only the guest's first name is shown publicly. */
function firstName(name: string): string {
  const [first] = name.trim().split(/\s+/)
  return first || name
}

function Stars({ rating, label }: { rating: number; label: string }) {
  const filled = Math.max(0, Math.min(5, Math.round(rating)))
  return (
    <div role="img" aria-label={label} data-rating={filled} className="flex items-center gap-1">
      {Array.from({ length: 5 }).map((_, index) => (
        <Star
          key={index}
          size={16}
          aria-hidden
          className={index < filled ? 'fill-primary text-primary' : 'text-text-muted opacity-30'}
        />
      ))}
    </div>
  )
}

/**
 * Public reviews section (#avaliacoes, the navbar "opiniones" target): published
 * reviews of the property with their honest source label, or — when the site has
 * none yet — a message plus the owner-configured Airbnb / Booking.com links.
 * Always renders the anchor, even when the property or its reviews are missing.
 */
export default async function GuestReviews() {
  const t = await getTranslations('Guest.reviews')
  const locale = resolveLocale(await getLocale())
  const property = await getActivePropertyWithRoomsBySlug(FEATURED_PROPERTY_SLUG)
  const reviews: PublicReview[] = property ? await getPublishedReviewsForProperty(property.id) : []

  const airbnbUrl = property?.airbnbUrl?.trim() || null
  const bookingUrl = property?.bookingUrl?.trim() || null

  const platforms = [
    { key: 'airbnb' as const, href: airbnbUrl },
    { key: 'booking' as const, href: bookingUrl },
  ].filter((platform): platform is { key: 'airbnb' | 'booking'; href: string } => Boolean(platform.href))

  return (
    <section
      id="avaliacoes"
      data-spy="#avaliacoes"
      aria-labelledby="avaliacoes-title"
      className="scroll-mt-28 bg-background py-24 lg:py-32"
    >
      <div className="mx-auto w-full max-w-6xl px-6 sm:px-8">
        <header className="max-w-2xl">
          <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">{t('eyebrow')}</p>
          <h2
            id="avaliacoes-title"
            className="mt-4 text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl lg:text-5xl"
          >
            {t('title')}
          </h2>
        </header>

        {reviews.length > 0 ? (
          <ul className="mt-12 grid gap-6 md:grid-cols-2 lg:mt-16 lg:grid-cols-3">
            {reviews.map((review) => {
              const stayDate = review.checkIn ?? review.stayDate
              const sourceKey = SOURCE_KEYS[review.source]
              const sourceLabel = sourceKey ? t(`source.${sourceKey}`) : t('source.other')
              return (
                <li
                  key={review.id}
                  className="flex flex-col gap-5 rounded-3xl bg-surface p-6 ring-1 ring-line shadow-soft sm:p-8"
                >
                  <Stars rating={review.rating} label={t('ratingAria', { rating: review.rating })} />
                  {review.comment?.trim() && (
                    <p className="text-pretty font-body text-base leading-relaxed text-text-main">{review.comment}</p>
                  )}
                  <footer className="mt-auto flex flex-col gap-1">
                    <p className="font-body text-sm font-medium text-text-main">{firstName(review.guestName)}</p>
                    <p className="font-body text-xs text-text-muted">
                      {stayDate
                        ? `${t('stayIn', { date: format(stayDate, 'MMMM yyyy', { locale: DATE_FNS_LOCALES[locale] }) })} · `
                        : null}
                      {sourceLabel}
                    </p>
                  </footer>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="mt-12 max-w-2xl rounded-3xl bg-surface p-8 ring-1 ring-line shadow-soft sm:p-10 lg:mt-16">
            <p className="text-pretty font-body text-base leading-relaxed text-text-muted">{t('empty')}</p>
            {platforms.length > 0 && (
              <ul className="mt-8 flex flex-wrap gap-4">
                {platforms.map((platform) => (
                  <li key={platform.key}>
                    <a
                      href={platform.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 font-body text-sm font-medium text-background transition-opacity hover:opacity-90"
                    >
                      {t(`links.${platform.key}`)}
                      <ExternalLink size={16} aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
