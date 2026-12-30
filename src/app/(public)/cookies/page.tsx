import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import { contactEmail } from '@/shared/lib/contact'
import CookiePreferencesReset from './CookiePreferencesReset'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Legal.cookies.metadata')
  return {
    title: t('title'),
    description: t('description'),
  }
}

export default async function CookiesPage() {
  const t = await getTranslations('Legal.cookies')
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
              <p>{t('s1.p1')}</p>
              <p>{t('s1.p2')}</p>
            </section>

            {/* 2 */}
            <section className="mb-8">
              <h2>{t('s2.title')}</h2>

              <h3>{t('s2.essentialTitle')}</h3>
              <p>{t('s2.essentialDesc')}</p>
              <div className="overflow-x-auto mb-6">
                <table>
                  <thead>
                    <tr>
                      <th>{t('s2.tableName')}</th>
                      <th>{t('s2.tableType')}</th>
                      <th>{t('s2.tablePurpose')}</th>
                      <th>{t('s2.tableDuration')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><code>rg-cookie-consent</code></td>
                      <td>{t('s2.essentialType')}</td>
                      <td>{t('s2.consentPurpose')}</td>
                      <td>{t('s2.oneYear')}</td>
                    </tr>
                    <tr>
                      <td><code>next-auth.session-token</code></td>
                      <td>{t('s2.essentialType')}</td>
                      <td>{t('s2.sessionPurpose')}</td>
                      <td>{t('s2.thirtyDays')}</td>
                    </tr>
                    <tr>
                      <td><code>__Secure-next-auth.session-token</code></td>
                      <td>{t('s2.essentialType')}</td>
                      <td>{t('s2.secureSessionPurpose')}</td>
                      <td>{t('s2.thirtyDays')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <h3>{t('s2.analyticsTitle')}</h3>
              <p>{t('s2.analyticsDesc')}</p>
              <div className="overflow-x-auto mb-6">
                <table>
                  <thead>
                    <tr>
                      <th>{t('s2.tableName')}</th>
                      <th>{t('s2.tableType')}</th>
                      <th>{t('s2.tablePurpose')}</th>
                      <th>{t('s2.tableDuration')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><code>_ga</code></td>
                      <td>{t('s2.analyticsType')}</td>
                      <td>{t('s2.gaPurpose')}</td>
                      <td>{t('s2.twoYears')}</td>
                    </tr>
                    <tr>
                      <td><code>_gid</code></td>
                      <td>{t('s2.analyticsType')}</td>
                      <td>{t('s2.gidPurpose')}</td>
                      <td>{t('s2.twentyFourHours')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <h3>{t('s2.marketingTitle')}</h3>
              <p>
                {t('s2.marketingBefore')}{' '}
                <strong>{t('s2.marketingStrong')}</strong>{' '}
                {t('s2.marketingAfter')}
              </p>
            </section>

            {/* 3 */}
            <section className="mb-8">
              <h2>{t('s3.title')}</h2>

              <h3>{t('s3.prefsTitle')}</h3>
              <p>{t('s3.prefsDesc')}</p>
              <CookiePreferencesReset />

              <h3>{t('s3.browserTitle')}</h3>
              <p>{t('s3.browserDesc')}</p>
              <ul>
                <li>
                  <strong>{t('s3.browserChromeLabel')}</strong> {t('s3.browserChromeDesc')}
                </li>
                <li>
                  <strong>{t('s3.browserFirefoxLabel')}</strong> {t('s3.browserFirefoxDesc')}
                </li>
                <li>
                  <strong>{t('s3.browserSafariLabel')}</strong> {t('s3.browserSafariDesc')}
                </li>
                <li>
                  <strong>{t('s3.browserEdgeLabel')}</strong> {t('s3.browserEdgeDesc')}
                </li>
              </ul>
              <p>{t('s3.disclaimer')}</p>
            </section>

            {/* 4 */}
            <section className="mb-8">
              <h2>{t('s4.title')}</h2>
              <p>{t('s4.p1')}</p>
              <p>
                {email ? (
                  <>
                    {t('s4.contactBefore')}{' '}
                    <a href={`mailto:${email}`}>{email}</a>.
                  </>
                ) : (
                  t('s4.contactNoEmail')
                )}
              </p>
            </section>

          </div>
        </article>
      </main>

      <Footer />
    </div>
  )
}
