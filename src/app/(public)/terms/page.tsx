import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import { contactEmail } from '@/shared/lib/contact'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Legal.terms.metadata')
  return {
    title: t('title'),
    description: t('description'),
  }
}

export default async function TermsPage() {
  const t = await getTranslations('Legal.terms')
  const email = contactEmail()

  return (
    <div className="bg-background min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 py-12 container-main px-0">
        <article className="max-w-3xl mx-auto">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-sm text-text-muted hover:text-primary mb-8 transition-colors"
          >
            <span className="material-symbols-outlined text-base">arrow_back</span>
            {t('back')}
          </Link>

          <header className="mb-10">
            <h1 className="text-4xl font-extrabold text-text-main tracking-tight mb-3">
              {t('title')}
            </h1>
            <p className="text-sm text-text-muted">{t('updated')}</p>
          </header>

          <div className="prose-legal">

            {/* 1 */}
            <section className="mb-8">
              <h2>{t('s1.title')}</h2>
              <p>{t('s1.intro')}</p>
              <ul>
                <li><strong>{t('s1.entityLabel')}</strong> {t('s1.entityValue')}</li>
                <li><strong>{t('s1.seatLabel')}</strong> {t('s1.seatValue')}</li>
                {email && (
                  <li><strong>{t('s1.emailLabel')}</strong>{' '}
                    <a href={`mailto:${email}`}>{email}</a>
                  </li>
                )}
                <li><strong>{t('s1.registrationLabel')}</strong> {t('s1.registrationValue')}</li>
              </ul>
              {!email && <p>{t('s1.contactNoEmail')}</p>}
              <p>{t('s1.acceptance')}</p>
            </section>

            {/* 2 */}
            <section className="mb-8">
              <h2>{t('s2.title')}</h2>
              <h3>{t('s2.h21')}</h3>
              <p>{t('s2.p21')}</p>
              <h3>{t('s2.h22')}</h3>
              <p>
                {t('s2.p22Before')}{' '}
                <strong>{t('s2.p22Strong')}</strong>
                {t('s2.p22After')}
              </p>
              <h3>{t('s2.h23')}</h3>
              <p>{t('s2.p23')}</p>
              <h3>{t('s2.h24')}</h3>
              <p>{t('s2.p24')}</p>
            </section>

            {/* 3 */}
            <section className="mb-8">
              <h2>{t('s3.title')}</h2>
              <ul>
                <li>
                  {t('s3.b1Before')} <strong>{t('s3.b1Strong')}</strong>{t('s3.b1After')}
                </li>
                <li>{t('s3.b2Before')} <strong>{t('s3.b2Strong')}</strong>{t('s3.b2After')}</li>
                <li>{t('s3.b3')}</li>
                <li>{t('s3.b4')}</li>
                <li>{t('s3.b5')}</li>
              </ul>
            </section>

            {/* 4 */}
            <section className="mb-8">
              <h2>{t('s4.title')}</h2>
              <p>{t('s4.intro')}</p>
              <h3>{t('s4.flexibleTitle')}</h3>
              <p>
                {t('s4.flexibleBefore')}{' '}
                <strong>{t('s4.flexibleStrong')}</strong>{t('s4.flexibleAfter')}
              </p>
              <h3>{t('s4.moderateTitle')}</h3>
              <p>
                {t('s4.moderateBefore')}{' '}
                <strong>{t('s4.moderateStrong')}</strong>{t('s4.moderateAfter')}
              </p>
              <h3>{t('s4.strictTitle')}</h3>
              <p>
                <strong>{t('s4.strictStrong')}</strong>{t('s4.strictAfter')}
              </p>
              <p>{email ? t('s4.cancelContact', { email }) : t('s4.cancelContactNoEmail')}</p>
            </section>

            {/* 5 */}
            <section className="mb-8">
              <h2>{t('s5.title')}</h2>
              <ul>
                <li>
                  <strong>{t('s5.checkInLabel')}</strong> {t('s5.checkInBefore')}{' '}
                  <strong>{t('s5.checkInTime')}</strong>{t('s5.checkInAfter')}
                </li>
                <li>
                  <strong>{t('s5.checkOutLabel')}</strong> {t('s5.checkOutBefore')}{' '}
                  <strong>{t('s5.checkOutTime')}</strong>{t('s5.checkOutAfter')}
                </li>
                <li>
                  {t('s5.accessBefore')}{' '}
                  <strong>{t('s5.accessStrong')}</strong>{t('s5.accessAfter')}
                </li>
                <li>{t('s5.idDoc')}</li>
              </ul>
            </section>

            {/* 6 */}
            <section className="mb-8">
              <h2>{t('s6.title')}</h2>
              <ul>
                <li>{t('s6.damage')}</li>
                <li>
                  {t('s6.depositBefore')} <strong>{t('s6.depositStrong')}</strong>{' '}
                  {t('s6.depositMid')} <strong>{t('s6.depositDays')}</strong>{' '}
                  {t('s6.depositAfter')}
                </li>
                <li>{t('s6.parties')}</li>
                <li>{t('s6.maxGuests')}</li>
                <li>{t('s6.rules')}</li>
              </ul>
            </section>

            {/* 7 */}
            <section className="mb-8">
              <h2>{t('s7.title')}</h2>
              <p>{t('s7.p1')}</p>
              <p>{t('s7.p2')}</p>
            </section>

            {/* 8 */}
            <section className="mb-8">
              <h2>{t('s8.title')}</h2>
              <p>
                {t('s8.p1Before')} <strong>{t('s8.p1Law')}</strong>{t('s8.p1Mid')}{' '}
                <strong>{t('s8.p1Courts')}</strong>{t('s8.p1After')}
              </p>
              <p>
                {t('s8.p2Before')}{' '}
                <a href="https://www.centroarbitragemlisboa.pt" target="_blank" rel="noopener noreferrer">
                  centroarbitragemlisboa.pt
                </a>{t('s8.p2After')}
              </p>
            </section>

          </div>
        </article>
      </main>

      <Footer />
    </div>
  )
}
