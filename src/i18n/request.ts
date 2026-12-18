import { getRequestConfig } from 'next-intl/server'
import { cookies } from 'next/headers'

/** Cookie that holds the active locale. Shared by contract with `src/proxy.ts` and `Navbar.tsx`. */
export const LOCALE_COOKIE = 'rg-locale'

const SUPPORTED_LOCALES = ['pt', 'en', 'es'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

const DEFAULT_LOCALE: Locale = 'pt'

function normalizeLocale(value: string | undefined): Locale | null {
  const base = value?.trim().toLowerCase().split('-')[0]
  return SUPPORTED_LOCALES.find((locale) => locale === base) ?? null
}

/** Resolves a raw cookie value to a supported locale; missing or invalid falls back to `pt`. */
export function resolveLocale(value: string | undefined): Locale {
  return normalizeLocale(value) ?? DEFAULT_LOCALE
}

export default getRequestConfig(async () => {
  const store = await cookies()
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value)

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  }
})
