/**
 * Single source of truth for locale configuration.
 *
 * Must stay dependency-free: `src/proxy.ts` imports it and must not pull
 * next-intl's server runtime into the proxy bundle.
 */

export const LOCALE_COOKIE = 'rg-locale'

export const SUPPORTED_LOCALES = ['pt', 'en', 'es'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

export const DEFAULT_LOCALE: Locale = 'pt'

export const COOKIE_MAX_AGE = 60 * 60 * 24 * 365

export const TIME_ZONE = 'Europe/Lisbon'

/** Normalizes a raw tag (e.g. `en-GB`) to a supported locale, or `null` when unsupported. */
export function normalizeLocale(value: string | undefined): Locale | null {
  const base = value?.trim().toLowerCase().split('-')[0]
  return SUPPORTED_LOCALES.find((locale) => locale === base) ?? null
}

/** Resolves a raw cookie value to a supported locale; missing or invalid falls back to `pt`. */
export function resolveLocale(value: string | undefined): Locale {
  return normalizeLocale(value) ?? DEFAULT_LOCALE
}
