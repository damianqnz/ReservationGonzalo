import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'

// Locale helpers are duplicated from `src/i18n/request.ts` on purpose: importing that
// module here would pull next-intl's server runtime into the proxy bundle.
const LOCALE_COOKIE = 'rg-locale'
const SUPPORTED_LOCALES = ['pt', 'en', 'es'] as const
const DEFAULT_LOCALE = 'pt'
const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365

type Locale = (typeof SUPPORTED_LOCALES)[number]

function normalizeLocale(value: string | undefined): Locale | null {
  const base = value?.trim().toLowerCase().split('-')[0]
  return SUPPORTED_LOCALES.find((locale) => locale === base) ?? null
}

function localeFromAcceptLanguage(header: string | null): Locale {
  if (!header) return DEFAULT_LOCALE

  const ranked = header
    .split(',')
    .map((entry) => {
      const [tag, ...params] = entry.split(';')
      const weight = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
      const quality = weight ? Number(weight.slice(2)) : 1
      return { tag: tag.trim(), quality: Number.isFinite(quality) ? quality : 0 }
    })
    .filter((entry) => entry.tag.length > 0 && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality)

  for (const entry of ranked) {
    const locale = normalizeLocale(entry.tag)
    if (locale) return locale
  }

  return DEFAULT_LOCALE
}

/** Seeds `rg-locale` on the first visit so the server render already has a locale. */
function withLocaleCookie(request: NextRequest, response: NextResponse): NextResponse {
  if (normalizeLocale(request.cookies.get(LOCALE_COOKIE)?.value)) return response

  response.cookies.set({
    name: LOCALE_COOKIE,
    value: localeFromAcceptLanguage(request.headers.get('accept-language')),
    path: '/',
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: 'lax',
  })

  return response
}

export async function proxy(request: NextRequest) {
  const session = await auth()
  const role = session?.user?.role
  const email = session?.user?.email
  const path = request.nextUrl.pathname

  // ── Protect /dashboard and its sub-routes ──────────────────────────────────
  if (path.startsWith('/dashboard')) {
    if (!session) {
      return withLocaleCookie(request, NextResponse.redirect(new URL('/login', request.url)))
    }
    if (role !== 'OWNER' && role !== 'ADMIN') {
      const portalUrl = email
        ? `/portal?email=${encodeURIComponent(email)}`
        : '/portal'
      return withLocaleCookie(request, NextResponse.redirect(new URL(portalUrl, request.url)))
    }
  }

  // ── Auto-redirect authenticated users away from /login ────────────────────
  if (path === '/login' && session) {
    if (role === 'OWNER' || role === 'ADMIN') {
      return withLocaleCookie(request, NextResponse.redirect(new URL('/dashboard', request.url)))
    }
    const portalUrl = email
      ? `/portal?email=${encodeURIComponent(email)}`
      : '/portal'
    return withLocaleCookie(request, NextResponse.redirect(new URL(portalUrl, request.url)))
  }

  return withLocaleCookie(request, NextResponse.next())
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
}
