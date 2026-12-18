import type { Metadata } from 'next'
import { Plus_Jakarta_Sans, Outfit } from 'next/font/google'
import './globals.css'
import { getLocale, getMessages, getTranslations } from 'next-intl/server'
import { Providers } from '@/shared/providers/Providers'
import { TIME_ZONE } from '@/i18n/config'
import CookieBanner from '@/shared/components/ui/CookieBanner'
import { Toaster } from 'sileo'
import TawkChat from '@/shared/components/ui/TawkChat'

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: '--font-display',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
})

const outfit = Outfit({
  variable: '--font-body',
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  display: 'swap',
})

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Layout.metadata')

  return {
    title: {
      default: t('title'),
      template: '%s | ReservationGonzalo',
    },
    description: t('description'),
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale()
  const messages = await getMessages()

  return (
    <html lang={locale}>
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className={`${plusJakartaSans.variable} ${outfit.variable} font-body text-text-main antialiased`}>
        <Providers locale={locale} messages={messages} timeZone={TIME_ZONE}>
          {children}
          <CookieBanner />
          <Toaster position="top-right" />
          <TawkChat />
        </Providers>
      </body>
    </html>
  )
}
