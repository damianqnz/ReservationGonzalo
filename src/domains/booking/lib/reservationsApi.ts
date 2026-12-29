import { assertOk } from '@/shared/lib/feedback'

/** PATCH /api/reservations/:id; rejects (server message or `fallback`, plus any `code`) unless the API accepted it. */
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
  const copy = res.clone()
  try {
    await assertOk(res, fallback)
  } catch (error) {
    const body = (await copy.json().catch(() => null)) as { code?: string } | null
    throw Object.assign(error as Error, { code: body?.code })
  }
}
