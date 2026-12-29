import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import AboutUs from '@/shared/components/marketing/AboutUs'
import { resolveLocale, type Locale } from '@/i18n/config'

const SITE_URL = 'https://reservationgonzalo.pt'
const OG_IMAGE_PATH = '/world/og.jpg'
const absoluteUrl = (path: string) => `${SITE_URL}${path}`
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

const OG_LOCALES: Record<Locale, string> = {
  pt: 'pt_PT',
  en: 'en_US',
  es: 'es_ES',
}

// ── SEO metadata ──────────────────────────────────────────────────────────

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('About.metadata')
  const locale = resolveLocale(await getLocale())

  return {
    title: t('title'),
    description: t('description'),
    keywords: [
      'Casa M&O',
      'alojamento Parede Cascais',
      'casa férias Parede',
      'reserva direta Cascais',
      'short-term rental Parede',
      'Parede beach house',
      'Gonzalo anfitrião',
    ],
    alternates: {
      canonical: absoluteUrl('/about'),
    },
    openGraph: {
      title: t('ogTitle'),
      description: t('ogDescription'),
      url: absoluteUrl('/about'),
      siteName: 'ReservationGonzalo',
      type: 'website',
      locale: OG_LOCALES[locale],
      images: [
        {
          url: absoluteUrl(OG_IMAGE_PATH),
          width: 1200,
          height: 630,
          alt: t('imageAlt'),
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: t('twitterTitle'),
      description: t('twitterDescription'),
      images: [absoluteUrl(OG_IMAGE_PATH)],
    },
  }
}

// ── Page ──────────────────────────────────────────────────────────────────

export default async function AboutPage() {
  const t = await getTranslations('About.metadata')

  // Safe server-generated JSON-LD from the house facts, not user content
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name: 'Casa M&O',
    description: t('jsonLdDescription'),
    url: SITE_URL,
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Parede',
      addressRegion: 'Lisboa',
      addressCountry: 'PT',
    },
    image: [
      absoluteUrl('/world/stop-0-exterior.webp'),
      absoluteUrl('/images/exterior10.webp'),
      absoluteUrl('/world/stop-8-praia.webp'),
    ],
    numberOfRooms: 4,
    maximumAttendeeCapacity: 10,
    amenityFeature: [
      { '@type': 'LocationFeatureSpecification', name: t('amenityPool'), value: true },
      { '@type': 'LocationFeatureSpecification', name: t('amenityBarbecue'), value: true },
      { '@type': 'LocationFeatureSpecification', name: t('amenityBalcony'), value: true },
      { '@type': 'LocationFeatureSpecification', name: t('amenityLaundry'), value: true },
    ],
  }

  return (
    <>
      {/* Safe: hardcoded server-side JSON-LD, not user content */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJson(jsonLd) }}
      />
      <Navbar />
      <div className="pt-20">
        <AboutUs />
      </div>
      <Footer />
    </>
  )
}
