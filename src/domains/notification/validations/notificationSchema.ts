import { z } from 'zod'

// ─── Check-in email ───────────────────────────────────────────────────────────

export const checkinReminderSchema = z.object({
  bookingId: z.string().min(1),
  /** The host accepted that an unpaid booking receives the codes */
  confirmUnpaid: z.boolean().optional(),
})

export const resendEmailSchema = z.object({
  bookingId: z.string().min(1),
  kind: z.enum(['BOOKING_CONFIRMATION', 'CHECK_IN_REMINDER', 'REVIEW_INVITATION']),
})

export const whatsAppLinkSchema = z.object({ bookingId: z.string().min(1) })

// ─── Push notifications ───────────────────────────────────────────────────────

export const pushSubscribeSchema = z.object({
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth:   z.string().min(1),
    }),
  }),
})

export const pushUnsubscribeSchema = z.object({
  endpoint: z.string().url(),
})
