import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireRole } from '@/shared/lib/authz'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { logError } from '@/shared/lib/logger'
import { invalid } from '@/shared/lib/apiResponse'

const schema = z.object({
  address: z.string().optional(),
  city: z.string().min(1, 'city is required'),
  country: z.string().optional(),
})

interface NominatimResult {
  lat: string
  lon: string
  display_name: string
}

let warnedNoContact = false

/**
 * Nominatim's usage policy asks automated clients to identify themselves with a
 * real contact point. The contact always comes from configuration —
 * `NOMINATIM_CONTACT` (an email or URL), falling back to the site URLs — and is
 * never invented here. With nothing configured the app still identifies itself
 * by name only, and the missing contact is logged once per process so the
 * operator can set the variable.
 */
function nominatimUserAgent(): string {
  const contact =
    process.env.NOMINATIM_CONTACT ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL
  if (!contact) {
    if (!warnedNoContact) {
      warnedNoContact = true
      logError(
        'geocode:userAgent',
        'No Nominatim contact configured: set NOMINATIM_CONTACT (or NEXT_PUBLIC_SITE_URL / NEXT_PUBLIC_APP_URL) so the User-Agent sent to OpenStreetMap carries a contact point.',
      )
    }
    return 'ReservationGonzalo/1.0'
  }
  return `ReservationGonzalo/1.0 (+${contact})`
}

/**
 * GET /api/geocode
 * Geocode an address using Nominatim (OpenStreetMap, no API key required).
 * OWNER/ADMIN only (used by the dashboard property form); 1 request / second / user
 * to respect Nominatim's usage policy.
 *
 * Query params are validated first: an invalid request must not consume the
 * 1/s budget (R3-003).
 *
 * Query params: address?, city, country?
 * Returns: { data: { lat, lng, displayName } | null, error: string | null }
 */
export async function GET(req: NextRequest) {
  const guard = await requireRole('OWNER')
  if (!guard.ok) return guard.response

  const params = Object.fromEntries(req.nextUrl.searchParams)
  const result = schema.safeParse(params)

  if (!result.success) {
    return invalid(result.error)
  }

  if (!(await checkRateLimit(`geocode:${guard.user.id}`, 1, 1000))) {
    return NextResponse.json(
      { data: null, error: 'Too many requests. Please try again later.' },
      { status: 429 },
    )
  }

  const { address, city, country } = result.data
  const query = [address, city, country].filter(Boolean).join(', ')

  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`

    const res = await fetch(url, {
      headers: { 'User-Agent': nominatimUserAgent() },
      // Cache geocoding results for 24 h — addresses don't change often
      next: { revalidate: 86_400 },
    })

    if (!res.ok) {
      return NextResponse.json(
        { data: null, error: 'Serviço de geocodificação indisponível.' },
        { status: 502 },
      )
    }

    const data = (await res.json()) as NominatimResult[]

    if (!data.length) {
      return NextResponse.json(
        { data: null, error: 'Endereço não encontrado. Tente ser mais específico.' },
        { status: 404 },
      )
    }

    return NextResponse.json({
      data: {
        lat: parseFloat(data[0].lat),
        lng: parseFloat(data[0].lon),
        displayName: data[0].display_name,
      },
      error: null,
    })
  } catch (error) {
    console.error('[geocode/GET]', error)
    return NextResponse.json(
      { data: null, error: 'Ocorreu um erro inesperado.' },
      { status: 500 },
    )
  }
}
