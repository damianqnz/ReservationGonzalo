import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import HelpFaq from '@/shared/components/marketing/HelpFaq'
import { absoluteUrl } from '@/shared/utils/jsonLd'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Faq.metadata')
  return {
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: absoluteUrl('/faqs'),
    },
    openGraph: {
      title: t('ogTitle'),
      description: t('ogDescription'),
      url: absoluteUrl('/faqs'),
      siteName: 'ReservationGonzalo',
      type: 'website',
      locale: 'pt_PT',
    },
  }
}

export default function FaqsPage() {
  return (
    <>
      <Navbar />
      <div className="pt-20">
        <HelpFaq />
      </div>
      <Footer />
    </>
  )
}
