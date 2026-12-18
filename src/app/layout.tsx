import type { Metadata, Viewport } from 'next'
import { Hina_Mincho, Zen_Kaku_Gothic_New } from 'next/font/google'
import './globals.css'
import { getLocale, getMessages, getTranslations } from 'next-intl/server'
import { Providers } from '@/shared/providers/Providers'
import { TIME_ZONE } from '@/i18n/config'
import CookieBanner from '@/shared/components/ui/CookieBanner'
import { Toaster } from 'sileo'
import TawkChat from '@/shared/components/ui/TawkChat'

const hinaMincho = Hina_Mincho({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-hina',
  display: 'swap',
})

const zenKaku = Zen_Kaku_Gothic_New({
  weight: ['400', '500'],
  subsets: ['latin'],
  variable: '--font-zen',
  display: 'swap',
})

export const viewport: Viewport = {
  themeColor: '#131209',
}

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Layout.metadata')

  return {
    metadataBase: new URL(SITE_URL),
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
    <html lang={locale} className={`${hinaMincho.variable} ${zenKaku.variable}`}>
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-body text-text-main antialiased">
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
