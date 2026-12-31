import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/shared/lib/auth'
import { REVIEW_TOKEN_MAX_AGE, reviewTokenCookieName } from '@/domains/review/lib/reviewTokenCookie'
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
  // next.config's global Referrer-Policy would replace the route's own: override it from here
  const { pathname } = request.nextUrl
  if (pathname === '/api/guest/access' || /^\/api\/dashboard\/invoices\/[^/]+\/open$/.test(pathname)) {
    const response = NextResponse.next()
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
  }

  const session = await auth()
  const role = session?.user?.role
  const path = request.nextUrl.pathname

  // ── Move a review token out of the URL into a booking-scoped cookie ─────────
  const reviewMatch = path.match(/^\/review\/([^/]+)$/)
  if (request.method === 'GET' && reviewMatch && request.nextUrl.searchParams.has('token')) {
    const token = request.nextUrl.searchParams.get('token')?.trim() ?? ''
    const cleanUrl = request.nextUrl.clone()
    cleanUrl.searchParams.delete('token')
    const redirect = withLocaleCookie(request, NextResponse.redirect(cleanUrl))
    if (/^[A-Za-z0-9_-]{1,200}$/.test(token)) {
      redirect.cookies.set({
        name: reviewTokenCookieName(reviewMatch[1]),
        value: token,
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: REVIEW_TOKEN_MAX_AGE,
      })
    }
    redirect.headers.set('Referrer-Policy', 'no-referrer')
    redirect.headers.set('Cache-Control', 'no-store')
    redirect.headers.set('X-Robots-Tag', 'noindex, nofollow')
    return redirect
  }

  // ── Protect /dashboard and its sub-routes ──────────────────────────────────
  if (path.startsWith('/dashboard')) {
    if (!session) {
      return withLocaleCookie(request, NextResponse.redirect(new URL('/login', request.url)))
    }
    if (role !== 'OWNER' && role !== 'ADMIN') {
      return withLocaleCookie(request, NextResponse.redirect(new URL('/login?tab=guest', request.url)))
    }
  }

  // ── Auto-redirect owners away from /login ──────────────────────────────────
  // Guests stay on /login: its guest tab is where the booking lookup lives.
  if (path === '/login' && (role === 'OWNER' || role === 'ADMIN')) {
    return withLocaleCookie(request, NextResponse.redirect(new URL('/dashboard', request.url)))
  }

  const response = withLocaleCookie(request, NextResponse.next())

  // These pages carry a signed token, a payment client secret or door codes: never leak or cache them.
  if (/^\/(review|portal|confirmacion)(\/|$)/.test(path)) {
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.headers.set('X-Robots-Tag', 'noindex, nofollow')
    response.headers.set('Cache-Control', 'no-store')
  }

  return response
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)', '/api/guest/access', '/api/dashboard/invoices/:id/open'],
}
