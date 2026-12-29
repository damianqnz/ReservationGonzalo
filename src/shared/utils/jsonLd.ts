const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'

export const absoluteUrl = (path: string) => new URL(path, SITE_URL).toString()

/** JSON for an inline script: owner-written text cannot close the tag. */
export const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

// Countries are stored as ISO codes, except seeded rows that hold the name.
const COUNTRY_CODES: Record<string, string> = { portugal: 'PT' }

export function isoCountry(value: string): string | undefined {
  return /^[a-z]{2}$/i.test(value) ? value.toUpperCase() : COUNTRY_CODES[value.trim().toLowerCase()]
}
