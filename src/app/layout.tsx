import type { Metadata, Viewport } from 'next'
import { Hina_Mincho, Zen_Kaku_Gothic_New } from 'next/font/google'
import './globals.css'
import { getLocale, getMessages, getTranslations } from 'next-intl/server'
import { Providers } from '@/shared/providers/Providers'
import { TIME_ZONE } from '@/i18n/config'
import CookieBanner from '@/shared/components/ui/CookieBanner'
import { Toaster } from 'sileo'
import TawkChat from '@/shared/components/ui/TawkChat'
import MaintenanceBanner from '@/shared/components/ui/MaintenanceBanner'
import { getMaintenanceMode } from '@/domains/settings/services/settingsService'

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
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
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

/** Notice text while maintenance mode is on, otherwise null. A failed read must never break the site. */
async function getMaintenanceMessage(): Promise<string | null> {
  try {
    if (!(await getMaintenanceMode())) return null
    const t = await getTranslations('Layout.Maintenance')
    return t('banner')
  } catch (error) {
    console.error('[RootLayout] maintenance check failed', error)
    return null
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = await getLocale()
  const messages = await getMessages()
  const maintenanceMessage = await getMaintenanceMessage()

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
          {maintenanceMessage && <MaintenanceBanner message={maintenanceMessage} />}
          {children}
          <CookieBanner />
          <Toaster position="top-right" />
          <TawkChat />
        </Providers>
      </body>
    </html>
  )
}
