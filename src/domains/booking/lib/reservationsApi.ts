import { assertOk } from '@/shared/lib/feedback'

/** PATCH /api/reservations/:id; rejects (server message or `fallback`) unless the API accepted it. */
export async function patchReservation(
  bookingId: string,
  body: { action: 'checkin' | 'checkout' } | { status: 'CANCELLED' },
  fallback: string,
): Promise<void> {
  const res = await fetch(`/api/reservations/${bookingId}`, {
    method:  'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
  await assertOk(res, fallback)
}
