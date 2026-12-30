import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import { contactEmail } from '@/shared/lib/contact'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Legal.privacy.metadata')
  return {
    title: t('title'),
    description: t('description'),
  }
}

export default async function PrivacyPage() {
  const t = await getTranslations('Legal.privacy')
  const email = contactEmail()

  return (
    <div className="bg-background min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 py-12 container-main px-0">
        <article className="max-w-3xl mx-auto">
          {/* Back link */}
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
                {email && (
                  <li><strong>{t('s1.emailLabel')}</strong>{' '}
                    <a href={`mailto:${email}`}>{email}</a>
                  </li>
                )}
                <li><strong>{t('s1.addressLabel')}</strong> {t('s1.addressValue')}</li>
              </ul>
              <p>{t(email ? 's1.contact' : 's1.contactNoEmail')}</p>
            </section>

            {/* 2 */}
            <section className="mb-8">
              <h2>{t('s2.title')}</h2>
              <p>{t('s2.intro')}</p>
              <h3>{t('s2.identificationTitle')}</h3>
              <ul>
                <li>{t('s2.idName')}</li>
                <li>{t('s2.idEmail')}</li>
                <li>{t('s2.idPhone')}</li>
                <li>{t('s2.idCountry')}</li>
              </ul>
              <h3>{t('s2.bookingTitle')}</h3>
              <ul>
                <li>{t('s2.bookingDates')}</li>
                <li>{t('s2.bookingGuests')}</li>
                <li>{t('s2.bookingMessages')}</li>
                <li>{t('s2.bookingCode')}</li>
              </ul>
              <h3>{t('s2.paymentTitle')}</h3>
              <p>
                {t('s2.paymentBefore')}{' '}
                <strong>{t('s2.paymentStripe')}</strong>{' '}
                {t('s2.paymentAfter')}
              </p>
              <h3>{t('s2.navigationTitle')}</h3>
              <ul>
                <li>{t('s2.navIp')}</li>
                <li>{t('s2.navBrowser')}</li>
                <li>{t('s2.navPages')}</li>
              </ul>
            </section>

            {/* 3 */}
            <section className="mb-8">
              <h2>{t('s3.title')}</h2>
              <p>{t('s3.intro')}</p>
              <ul>
                <li>
                  <strong>{t('s3.bookingLabel')}</strong> {t('s3.bookingDesc')}
                </li>
                <li>
                  <strong>{t('s3.paymentLabel')}</strong> {t('s3.paymentDesc')}
                </li>
                <li>
                  <strong>{t('s3.commsLabel')}</strong> {t('s3.commsDesc')}
                </li>
                <li>
                  <strong>{t('s3.marketingLabel')}</strong> {t('s3.marketingDesc')}
                </li>
                <li>
                  <strong>{t('s3.legalLabel')}</strong> {t('s3.legalDesc')}
                </li>
              </ul>
            </section>

            {/* 4 */}
            <section className="mb-8">
              <h2>{t('s4.title')}</h2>
              <ul>
                <li>
                  <strong>{t('s4.contractLabel')}</strong> {t('s4.contractDesc')}
                </li>
                <li>
                  <strong>{t('s4.consentLabel')}</strong> {t('s4.consentDesc')}
                </li>
                <li>
                  <strong>{t('s4.legalLabel')}</strong> {t('s4.legalDesc')}
                </li>
              </ul>
            </section>

            {/* 5 */}
            <section className="mb-8">
              <h2>{t('s5.title')}</h2>
              <p>{t('s5.intro')}</p>
              <ul>
                <li>
                  <strong>Stripe, Inc.</strong> — {t('s5.stripeDesc')}
                </li>
                <li>
                  <strong>Resend</strong> — {t('s5.resendDesc')}
                </li>
                <li>
                  <strong>Cloudinary</strong> — {t('s5.cloudinaryDesc')}
                </li>
              </ul>
              <p>
                <strong>{t('s5.noSellStrong')}</strong>{' '}
                {t('s5.noSellRest')}
              </p>
            </section>

            {/* 6 */}
            <section className="mb-8">
              <h2>{t('s6.title')}</h2>
              <ul>
                <li>
                  <strong>{t('s6.bookingLabel')}</strong> {t('s6.bookingMid')}{' '}
                  <strong>{t('s6.bookingYears')}</strong>{t('s6.bookingAfter')}
                </li>
                <li>
                  <strong>{t('s6.marketingLabel')}</strong> {t('s6.marketingDesc')}
                </li>
                <li>
                  <strong>{t('s6.navigationLabel')}</strong>{' '}
                  {t('s6.navigationBefore')}{' '}
                  <Link href="/cookies">{t('s6.navigationLink')}</Link>{t('s6.navigationAfter')}
                </li>
              </ul>
            </section>

            {/* 7 */}
            <section className="mb-8">
              <h2>{t('s7.title')}</h2>
              <p>{t('s7.intro')}</p>
              <ul>
                <li><strong>{t('s7.accessLabel')}</strong> — {t('s7.accessDesc')}</li>
                <li><strong>{t('s7.rectificationLabel')}</strong> — {t('s7.rectificationDesc')}</li>
                <li>
                  <strong>{t('s7.erasureLabel')}</strong> — {t('s7.erasureDesc')}
                </li>
                <li>
                  <strong>{t('s7.portabilityLabel')}</strong> — {t('s7.portabilityDesc')}
                </li>
                <li>
                  <strong>{t('s7.objectionLabel')}</strong> — {t('s7.objectionDesc')}
                </li>
                <li>
                  <strong>{t('s7.limitationLabel')}</strong> — {t('s7.limitationDesc')}
                </li>
              </ul>
              <p>
                {email ? (
                  <>
                    {t('s7.contactBefore')}{' '}
                    <a href={`mailto:${email}`}>{email}</a>. {t('s7.contactAfter')}
                  </>
                ) : (
                  <>{t('s7.contactNoEmail')} {t('s7.contactAfter')}</>
                )}
              </p>
              <p>
                {t('s7.complaintBefore')}{' '}
                <strong>{t('s7.complaintAuthority')}</strong> {t('s7.complaintMiddle')}{' '}
                <a href="https://www.cnpd.pt" target="_blank" rel="noopener noreferrer">
                  cnpd.pt
                </a>.
              </p>
            </section>

            {/* 8 */}
            <section className="mb-8">
              <h2>{t('s8.title')}</h2>
              <p>
                {t('s8.textBefore')}{' '}
                <Link href="/cookies">{t('s8.link')}</Link>{t('s8.textAfter')}
              </p>
            </section>

            {/* 9 */}
            <section className="mb-8">
              <h2>{t('s9.title')}</h2>
              <p>{t('s9.text')}</p>
            </section>

          </div>
        </article>
      </main>

      <Footer />
    </div>
  )
}
