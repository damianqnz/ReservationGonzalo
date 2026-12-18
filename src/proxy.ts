import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import {
  LOCALE_COOKIE,
  COOKIE_MAX_AGE,
  DEFAULT_LOCALE,
  normalizeLocale,
  type Locale,
} from '@/i18n/config'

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
    maxAge: COOKIE_MAX_AGE,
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
