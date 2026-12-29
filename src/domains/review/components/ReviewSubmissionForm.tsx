'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { CheckCircle2, Loader2, Send, Star } from 'lucide-react'

const MAX_COMMENT = 2000
const RATINGS = [1, 2, 3, 4, 5] as const

interface ReviewSubmissionFormProps {
  bookingId: string
  token: string
}

/** Public review form: rating 1–5 + comment, submitted to the token-checked API. */
export default function ReviewSubmissionForm({ bookingId, token }: ReviewSubmissionFormProps) {
  const t = useTranslations('Guest.review')
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (rating < 1) {
      setError(t('ratingRequired'))
      return
    }
    if (!comment.trim()) {
      setError(t('commentRequired'))
      return
    }

    setError(null)
    setSubmitting(true)
    try {
      const res = await fetch('/api/reviews/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId, token, rating, comment }),
      })
      if (res.ok) {
        setSubmitted(true)
        return
      }
      if (res.status === 409) setError(t('errorDuplicate'))
      else if (res.status === 404) setError(t('errorInvalid'))
      else if (res.status === 429) setError(t('errorRateLimit'))
      else setError(t('errorGeneric'))
    } catch {
      setError(t('errorGeneric'))
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <div
        role="status"
        className="rounded-3xl bg-surface p-8 text-center ring-1 ring-line shadow-soft sm:p-10"
      >
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-wash text-primary ring-1 ring-line">
          <CheckCircle2 size={24} aria-hidden />
        </span>
        <h2 className="mt-6 font-display text-2xl text-text-main">{t('successTitle')}</h2>
        <p className="mt-3 text-pretty font-body text-base leading-relaxed text-text-muted">
          {t('successBody')}
        </p>
      </div>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-3xl bg-surface p-8 ring-1 ring-line shadow-soft sm:p-10"
    >
      <fieldset className="border-0 p-0">
        <legend id="review-rating-label" className="font-body text-sm font-medium text-text-main">
          {t('ratingLabel')}
        </legend>
        <div
          role="radiogroup"
          aria-labelledby="review-rating-label"
          className="mt-4 flex flex-wrap gap-2"
        >
          {RATINGS.map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={t('starLabel', { rating: value })}
              onClick={() => setRating(value)}
              className="flex size-11 items-center justify-center rounded-full border border-line bg-wash transition-colors hover:bg-wash-strong"
            >
              <Star
                size={22}
                aria-hidden
                className={value <= rating ? 'fill-primary text-primary' : 'text-text-muted opacity-40'}
              />
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-8">
        <label htmlFor="review-comment" className="font-body text-sm font-medium text-text-main">
          {t('commentLabel')}
        </label>
        <textarea
          id="review-comment"
          name="comment"
          rows={5}
          maxLength={MAX_COMMENT}
          value={comment}
          onChange={(event) => setComment(event.target.value)}
          placeholder={t('commentPlaceholder')}
          className="mt-3 w-full rounded-2xl border border-line bg-wash px-4 py-3 font-body text-base text-text-main placeholder:text-text-muted transition-colors focus:border-line-strong focus:outline-none"
        />
      </div>

      {error && (
        <p role="alert" className="mt-4 font-body text-sm text-primary">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="mt-8 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-6 font-body text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      >
        {submitting ? (
          <Loader2 size={16} aria-hidden className="animate-spin" />
        ) : (
          <Send size={16} aria-hidden />
        )}
        {submitting ? t('submitting') : t('submit')}
      </button>
    </form>
  )
}
