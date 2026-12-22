import { NextResponse } from 'next/server'
import { z } from 'zod'

/**
 * API response contract (S29). Every route under src/app/api answers JSON
 * `{ data, error }`: `data` is the payload (or null) and `error` is a message
 * string (or null), never an object. Extra context goes next to them:
 *   - `code`:    a stable machine-readable code the client translates (checkout, coupons)
 *   - `details`: per-field validation messages (`{ field: string[] }`) on a 400
 * Everything else a route returns (totals, stats, pages) lives inside `data`.
 * Non-JSON answers (CSV, PDF, iCal) are exempt, as are errors from NextAuth itself.
 */

export interface ApiExtras {
  code?: string
  details?: Record<string, string[] | undefined>
}

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ data, error: null }, { status })
}

export function fail(error: string, status: number, extras: ApiExtras = {}): NextResponse {
  return NextResponse.json({ data: null, error, ...extras }, { status })
}

/** A failed Zod parse: the first issue is the message, the per-field messages are `details`. */
export function invalid(error: z.ZodError, status = 400): NextResponse {
  return fail(error.issues[0]?.message ?? 'Invalid request.', status, {
    details: z.flattenError(error).fieldErrors,
  })
}
