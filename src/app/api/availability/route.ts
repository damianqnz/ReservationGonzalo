import { NextRequest, NextResponse } from 'next/server'
import {
  checkAvailability,
  checkRoomAvailability,
  getUnavailableDates,
  getUnavailableDatesForRoom,
} from '@/domains/booking/services/availabilityService'
import { db } from '@/shared/lib/db'
import { logError } from '@/shared/lib/logger'
import { checkRateLimit } from '@/shared/lib/rateLimiter'
import { getClientIp } from '@/shared/lib/clientIp'
import {
  availabilityRangeSchema,
  unavailableDatesSchema,
} from '@/domains/booking/validations/bookingSchema'

const SEARCH_EVENT_LIMIT = 60
const SEARCH_EVENT_WINDOW_MS = 15 * 60 * 1000

/**
 * GET /api/availability
 *
 * Mode 1 — range check:
 *   ?propertyId=X&roomId=Y&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 *   → { data: { available: boolean }, error: null }
 *
 * Mode 2 — unavailable dates list:
 *   ?propertyId=X&roomId=Y
 *   → { data: { unavailableDates: string[] }, error: null }
 */
export async function GET(req: NextRequest) {
  const params = Object.fromEntries(req.nextUrl.searchParams)

  // Mode 2: get unavailable dates list
  if (!('startDate' in params) && !('endDate' in params)) {
    const result = unavailableDatesSchema.safeParse(params)
    if (!result.success) {
      return NextResponse.json(
        { data: null, error: result.error.flatten().fieldErrors },
        { status: 400 },
      )
    }

    const { propertyId, roomId } = result.data

    try {
      let dates: Date[] = []
      if (roomId) {
        dates = await getUnavailableDatesForRoom(roomId)
      } else if (propertyId) {
        dates = await getUnavailableDates(propertyId)
      } else {
        return NextResponse.json(
          { data: null, error: 'propertyId or roomId required' },
          { status: 400 },
        )
      }

      return NextResponse.json({
        data: { unavailableDates: dates.map((d) => d.toISOString()) },
        error: null,
      })
    } catch (error) {
      logError('availability/GET unavailable', error)
      return NextResponse.json(
        { data: null, error: 'An unexpected error occurred.' },
        { status: 500 },
      )
    }
  }

  // Mode 1: range check
  const result = availabilityRangeSchema.safeParse(params)
  if (!result.success) {
    return NextResponse.json(
      { data: null, error: result.error.flatten().fieldErrors },
      { status: 400 },
    )
  }

  const { propertyId, roomId, startDate, endDate } = result.data

  if (endDate <= startDate) {
    return NextResponse.json(
      { data: null, error: { endDate: ['endDate must be after startDate'] } },
      { status: 400 },
    )
  }

  try {
    let available = false
    if (roomId) {
      available = await checkRoomAvailability(roomId, startDate, endDate)
    } else if (propertyId) {
      available = await checkAvailability(propertyId, startDate, endDate)
    } else {
      return NextResponse.json(
        { data: null, error: 'propertyId or roomId required' },
        { status: 400 },
      )
    }

    const sessionId = req.cookies.get('rg-session-id')?.value ?? crypto.randomUUID()
    const clientIp = getClientIp(req)
    const response = NextResponse.json({ data: { available }, error: null })
    response.cookies.set('rg-session-id', sessionId, { httpOnly: true, maxAge: 86400, path: '/' })

    // Analytics only. The write is bounded per client IP (S25): over the limit the event is
    // dropped but the availability answer is unaffected. It is awaited so the write is not
    // lost when the serverless function freezes after the response, and a failure is logged,
    // never surfaced to the guest.
    try {
      if (await checkRateLimit(`availability:${clientIp}`, SEARCH_EVENT_LIMIT, SEARCH_EVENT_WINDOW_MS)) {
        await db.searchEvent.create({
          data: {
            propertyId: propertyId ?? null,
            roomId: roomId ?? null,
            checkIn: startDate,
            checkOut: endDate,
            sessionId,
            ipAddress: clientIp === 'unknown' ? null : clientIp,
          },
        })
      }
    } catch (eventError) {
      logError('availability/GET searchEvent', eventError, { propertyId, roomId })
    }

    return response
  } catch (error) {
    logError('availability/GET range', error)
    return NextResponse.json(
      { data: null, error: 'An unexpected error occurred.' },
      { status: 500 },
    )
  }
}
