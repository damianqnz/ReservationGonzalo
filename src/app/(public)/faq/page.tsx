import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import Navbar from '@/shared/components/layout/Navbar'
import Footer from '@/shared/components/layout/Footer'
import HelpFaq from '@/shared/components/marketing/HelpFaq'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Faq.metadata')
  return {
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: 'https://reservationgonzalo.pt/faq', // TODO: Replace with production URL
    },
    openGraph: {
      title: t('ogTitle'),
      description: t('ogDescription'),
      url: 'https://reservationgonzalo.pt/faq', // TODO: Replace with production URL
      siteName: 'ReservationGonzalo',
      type: 'website',
      locale: 'pt_PT',
    },
  }
}

export default function FaqPage() {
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
