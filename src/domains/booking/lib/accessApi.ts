import type { GuestEmailKind } from '@/domains/booking/lib/accessStatus'

export type AccessSendResult =
  | { ok: true; sentAt: string }
  | { ok: false; code: string; reason: string | null }

async function requestSend(url: string, payload: object): Promise<AccessSendResult> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = (await res.json()) as { data?: { sentAt: string }; code?: string; reason?: string }
    if (res.ok && body.data) return { ok: true, sentAt: body.data.sentAt }
    return { ok: false, code: body.code ?? 'UNEXPECTED', reason: body.reason ?? null }
  } catch {
    return { ok: false, code: 'UNEXPECTED', reason: null }
  }
}

/** The host's send or resend of the access details. Never rejects. */
export const requestAccessEmail = (bookingId: string, confirmUnpaid: boolean) =>
  requestSend('/api/emails/checkin', { bookingId, confirmUnpaid })

/** The host's resend of another guest email. Never rejects. */
export const requestResend = (bookingId: string, kind: GuestEmailKind) =>
  requestSend('/api/emails/resend', { bookingId, kind })
