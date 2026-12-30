export type AccessSendResult =
  | { ok: true; sentAt: string }
  | { ok: false; code: string; reason: string | null }

/** POST /api/emails/checkin: the host's send or resend of the access details. Never rejects. */
export async function requestAccessEmail(bookingId: string, confirmUnpaid: boolean): Promise<AccessSendResult> {
  try {
    const res = await fetch('/api/emails/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingId, confirmUnpaid }),
    })
    const body = (await res.json()) as { data?: { sentAt: string }; code?: string; reason?: string }
    if (res.ok && body.data) return { ok: true, sentAt: body.data.sentAt }
    return { ok: false, code: body.code ?? 'UNEXPECTED', reason: body.reason ?? null }
  } catch {
    return { ok: false, code: 'UNEXPECTED', reason: null }
  }
}
