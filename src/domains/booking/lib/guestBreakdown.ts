/**
 * Single source for the guest breakdown (adults + children <= 12) shared by the
 * search/booking validations, services, URL params and views.
 *
 * `guestCount` is always the total (adults + children). Legacy records and URLs
 * that only carry a total mean every guest is an adult.
 */

export interface GuestBreakdown {
  adults: number
  children: number
  /** adults + children */
  total: number
}

export interface GuestBreakdownInput {
  guestCount: number
  adults?: number | null
  children?: number | null
}

/**
 * Resolves the adult/child breakdown of a booking or search. Missing `adults`
 * means all guests are adults; missing `children` means 0.
 */
export function resolveGuestBreakdown(
  input: { adults?: number | null; children?: number | null; guestCount?: number | null },
): GuestBreakdown {
  const total = Math.max(0, input.guestCount ?? 0)
  const children = Math.max(0, input.children ?? 0)
  const adults = input.adults ?? Math.max(0, total - children)
  return { adults, children, total: adults + children }
}

/**
 * Returns the guest-breakdown violation, or null when the breakdown is valid.
 * A legacy payload without `adults`/`children` is valid (every guest is an adult).
 * Otherwise `guestCount` must equal adults + children and at least one adult must travel,
 * so a payload whose children consume the whole total is rejected.
 */
export function guestBreakdownIssue(
  input: GuestBreakdownInput,
): { field: 'adults' | 'guestCount'; message: string } | null {
  if (input.adults === undefined && input.children === undefined) return null
  const { adults, total } = resolveGuestBreakdown(input)
  if (total !== input.guestCount) {
    return { field: 'guestCount', message: 'guestCount must equal adults + children' }
  }
  if (adults < 1) return { field: 'adults', message: 'At least 1 adult required' }
  return null
}

/**
 * True when the supplied `guestCount` equals adults + children and at least one
 * adult travels. A legacy payload without `adults`/`children` passes (the total
 * is all adults).
 */
export function guestCountMatchesBreakdown(input: GuestBreakdownInput): boolean {
  return guestBreakdownIssue(input) === null
}

function parseIntAtLeast(value: string | undefined, min: number): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  return Number.isNaN(parsed) || parsed < min ? undefined : parsed
}

/**
 * Parses guest query params for a stay: the adults/children pair wins; a legacy
 * `guests` param is read as that many adults. Returns null when no valid guest
 * param is present.
 */
export function parseGuestParams(values: {
  guests?: string
  adults?: string
  children?: string
}): GuestBreakdown | null {
  const adults = parseIntAtLeast(values.adults, 1)
  const children = parseIntAtLeast(values.children, 0)
  if (adults !== undefined || children !== undefined) {
    const resolved = { adults: adults ?? 1, children: children ?? 0 }
    return { ...resolved, total: resolved.adults + resolved.children }
  }
  const legacyGuests = parseIntAtLeast(values.guests, 1)
  if (legacyGuests === undefined) return null
  return { adults: legacyGuests, children: 0, total: legacyGuests }
}
