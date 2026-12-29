export type SecurityEnv = 'development' | 'production'

type HeaderRule = { source: string; headers: { key: string; value: string }[] }

/**
 * Content-Security-Policy for the given environment (S31).
 *
 * - `'unsafe-eval'` is only needed by React's dev tooling (Fast Refresh / error overlay),
 *   so it is added in development only.
 * - `'unsafe-inline'` stays in `script-src` because Next.js App Router emits inline
 *   bootstrap/hydration scripts (`self.__next_f.push(...)`) and this app has no per-request
 *   nonce. Removing it needs nonce-based CSP, which forces dynamic rendering on every page.
 * - `'unsafe-inline'` stays in `style-src` because Next/React and next/font inject inline
 *   `<style>` tags and components set `style` attributes (e.g. emails, charts).
 */
function buildCsp(env: SecurityEnv): string {
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(env === 'development' ? ["'unsafe-eval'"] : []),
    'https://js.stripe.com',
    'https://embed.tawk.to',
  ].join(' ')

  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    'frame-src https://js.stripe.com https://embed.tawk.to',
    "img-src 'self' data: blob: https://res.cloudinary.com https://lh3.googleusercontent.com https://images.unsplash.com https://picsum.photos https://imagedelivery.net https://*.tile.openstreetmap.org",
    "connect-src 'self' https://api.stripe.com https://va.tawk.to wss://chat.tawk.to",
    "font-src 'self' data: https://fonts.gstatic.com https://fonts.googleapis.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "worker-src 'self' blob:",
  ].join('; ')
}

/** Pure builder for `next.config.ts` `headers()` so dev vs prod can be tested. */
export function buildSecurityHeaders(env: SecurityEnv): HeaderRule[] {
  const rules: HeaderRule[] = [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        { key: 'X-XSS-Protection', value: '1; mode=block' },
        { key: 'Content-Security-Policy', value: buildCsp(env) },
      ],
    },
  ]

  // HSTS only makes sense over HTTPS; sending it from localhost pins the browser to https.
  if (env === 'production') {
    rules.push({
      source: '/(.*)',
      headers: [
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
      ],
    })
  }

  return rules
}
