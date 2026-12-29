import type { Metadata } from 'next'
import Link from 'next/link'
import { cookies } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { ArrowLeft } from 'lucide-react'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import ReviewSubmissionForm from '@/domains/review/components/ReviewSubmissionForm'
import { reviewTokenCookieName } from '@/domains/review/lib/reviewTokenCookie'
import {
  getReviewInviteContext,
  type ReviewInviteContext,
} from '@/domains/review/services/guestReviewService'
import { logError } from '@/shared/lib/logger'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Guest.review')
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  }
}

interface PageProps {
  params: Promise<{ bookingId: string }>
}

function MessageCard({ title, body, backLabel }: { title: string; body: string; backLabel: string }) {
  return (
    <div className="rounded-3xl bg-surface p-8 text-center ring-1 ring-line shadow-soft sm:p-10">
      <h1 className="font-display text-3xl leading-tight text-text-main">{title}</h1>
      <p className="mt-4 text-pretty font-body text-base leading-relaxed text-text-muted">{body}</p>
      <Link
        href="/"
        className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-primary px-6 font-body text-sm font-medium text-background transition-opacity hover:opacity-90"
      >
        <ArrowLeft size={16} aria-hidden />
        {backLabel}
      </Link>
    </div>
  )
}

export default async function ReviewPage({ params }: PageProps) {
  const [{ bookingId }, cookieStore] = await Promise.all([params, cookies()])
  const t = await getTranslations('Guest.review')
  const token = cookieStore.get(reviewTokenCookieName(bookingId))?.value

  let context: ReviewInviteContext | null = null
  try {
    context = await getReviewInviteContext(bookingId, token)
  } catch (error) {
    logError('review/[bookingId]:invite', error)
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="py-24 lg:py-32">
        <div className="mx-auto w-full max-w-2xl px-6 sm:px-8">
          {context ? (
            <>
              <header className="max-w-xl">
                <p className="font-body text-xs font-medium uppercase tracking-[0.2em] text-primary">
                  {t('eyebrow')}
                </p>
                <h1 className="mt-4 text-balance font-display text-3xl leading-tight text-text-main sm:text-4xl lg:text-5xl">
                  {t('title')}
                </h1>
                <p className="mt-4 text-pretty font-body text-base leading-relaxed text-text-muted">
                  {t('greeting', { name: context.firstName })}
                </p>
                {context.propertyTitle && (
                  <p className="mt-2 font-body text-sm text-text-muted">
                    {t('propertyStay', { property: context.propertyTitle })}
                  </p>
                )}
              </header>

              <div className="mt-10 sm:mt-12">
                {context.alreadyReviewed ? (
                  <MessageCard
                    title={t('alreadyTitle')}
                    body={t('alreadyBody')}
                    backLabel={t('backHome')}
                  />
                ) : (
                  <ReviewSubmissionForm bookingId={context.bookingId} />
                )}
              </div>
            </>
          ) : (
            <MessageCard
              title={t('invalidTitle')}
              body={t('invalidBody')}
              backLabel={t('backHome')}
            />
          )}
        </div>
      </main>
      <Footer />
    </div>
  )
}
